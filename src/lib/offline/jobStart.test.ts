import { beforeEach, describe, expect, it, vi } from 'vitest';

const submitOrQueueMock = vi.fn();
vi.mock('./submitOrQueue', () => ({
  submitOrQueue: (...args: unknown[]) => submitOrQueueMock(...args),
}));

import { checkInOrQueue, startJobOrQueue } from './jobStart';

const START_DATA = { attendedBy: 'Driver One', detailDate: '2026-09-08', startTime: '09:15', visitStarted: true };

beforeEach(() => submitOrQueueMock.mockReset());

describe('checkInOrQueue', () => {
  it('posts the check-in through submitOrQueue with a stable per-job id', async () => {
    submitOrQueueMock.mockResolvedValueOnce({ status: 'sent', data: { success: true } });
    await expect(checkInOrQueue('J9')).resolves.toBe('sent');
    expect(submitOrQueueMock).toHaveBeenCalledWith({
      id: 'J9:check-in',
      url: '/api/mobile/assignments/J9/check-in',
      body: {},
      kind: 'job-check-in',
    });
  });

  it('reports queued when submitOrQueue parked it', async () => {
    submitOrQueueMock.mockResolvedValueOnce({ status: 'queued' });
    await expect(checkInOrQueue('J9')).resolves.toBe('queued');
  });

  it('encodes the job id in the url', async () => {
    submitOrQueueMock.mockResolvedValueOnce({ status: 'sent', data: {} });
    await checkInOrQueue('a/b');
    expect(submitOrQueueMock.mock.calls[0][0]).toMatchObject({ url: '/api/mobile/assignments/a%2Fb/check-in' });
  });
});

describe('startJobOrQueue', () => {
  it('sends check-in then start live, returning the start data', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: { success: true } })
      .mockResolvedValueOnce({ status: 'sent', data: START_DATA });
    const outcome = await startJobOrQueue('J9');
    expect(outcome).toEqual({ status: 'sent', data: START_DATA });
    expect(submitOrQueueMock).toHaveBeenNthCalledWith(1, expect.objectContaining({ kind: 'job-check-in', id: 'J9:check-in' }));
    expect(submitOrQueueMock).toHaveBeenNthCalledWith(2, {
      id: 'J9:start',
      url: '/api/mobile/assignments/J9/start',
      body: {},
      kind: 'job-start',
    });
  });

  it('force-queues start behind a queued check-in so the order survives replay', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'queued' })
      .mockResolvedValueOnce({ status: 'queued' });
    const outcome = await startJobOrQueue('J9');
    expect(outcome).toEqual({ status: 'queued' });
    expect(submitOrQueueMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ kind: 'job-start', forceQueue: true }));
  });

  it('reports queued when only the start itself had to be queued', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: { success: true } })
      .mockResolvedValueOnce({ status: 'queued' });
    await expect(startJobOrQueue('J9')).resolves.toEqual({ status: 'queued' });
    expect(submitOrQueueMock.mock.calls[1][0]).not.toHaveProperty('forceQueue');
  });

  it('scopes the start id per visit when a visitKey is given', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: {} })
      .mockResolvedValueOnce({ status: 'sent', data: START_DATA });
    await startJobOrQueue('J9', { visitKey: '1' });
    expect(submitOrQueueMock.mock.calls[1][0]).toMatchObject({ id: 'J9:start:1' });
  });

  it('propagates a server rejection (403 / 409) unchanged', async () => {
    const err = Object.assign(new Error('Replacement decision pending'), { status: 409 });
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: {} })
      .mockRejectedValueOnce(err);
    await expect(startJobOrQueue('J9')).rejects.toBe(err);
  });
});
