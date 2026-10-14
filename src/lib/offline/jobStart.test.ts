import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';

const submitOrQueueMock = vi.fn();
vi.mock('./submitOrQueue', () => ({
  submitOrQueue: (...args: unknown[]) => submitOrQueueMock(...args),
}));
const departIsQueuedMock = vi.fn<(assignmentId: string, visitKey?: string) => Promise<boolean>>(async () => false);
vi.mock('./jobDepart', () => ({
  departQueueId: (assignmentId: string, visitKey?: string) => `unowned:${assignmentId}:depart${visitKey ? `:${visitKey}` : ''}`,
  departIsQueued: (assignmentId: string, visitKey?: string) => departIsQueuedMock(assignmentId, visitKey),
}));

import { checkInOrQueue, startJobOrQueue } from './jobStart';

const START_DATA = { attendedBy: 'Driver One', detailDate: '2026-09-08', startTime: '09:15', visitStarted: true };

beforeEach(() => {
  submitOrQueueMock.mockReset();
  departIsQueuedMock.mockReset();
  departIsQueuedMock.mockResolvedValue(false);
});

describe('checkInOrQueue', () => {
  it('posts the check-in through submitOrQueue with a stable per-job id', async () => {
    submitOrQueueMock.mockResolvedValueOnce({ status: 'sent', data: { success: true } });
    await expect(checkInOrQueue('J9')).resolves.toBe('sent');
    expect(submitOrQueueMock).toHaveBeenCalledWith({
      id: 'unowned:J9:check-in',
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
  it('force-queues start behind a queued Depart so the server sees Depart first', async () => {
    departIsQueuedMock.mockResolvedValue(true);
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: { success: true } })
      .mockResolvedValueOnce({ status: 'queued' });
    await expect(startJobOrQueue('J9', { visitKey: '1' })).resolves.toEqual({ status: 'queued' });
    expect(departIsQueuedMock).toHaveBeenCalledWith('J9', '1');
    expect(submitOrQueueMock).toHaveBeenNthCalledWith(2, expect.objectContaining({
      kind: 'job-start', forceQueue: true, waitsFor: 'unowned:J9:depart:1',
    }));
  });

  it('sends check-in then start live, returning the start data', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: { success: true } })
      .mockResolvedValueOnce({ status: 'sent', data: START_DATA });
    const outcome = await startJobOrQueue('J9');
    expect(outcome).toEqual({ status: 'sent', data: START_DATA });
    expect(submitOrQueueMock).toHaveBeenNthCalledWith(1, expect.objectContaining({ kind: 'job-check-in', id: 'unowned:J9:check-in' }));
    expect(submitOrQueueMock).toHaveBeenNthCalledWith(2, {
      id: 'unowned:J9:start',
      url: '/api/mobile/assignments/J9/start',
      body: {},
      kind: 'job-start',
      conflictOn409: true,
    });
  });

  it('force-queues start behind a queued check-in so the order survives replay', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'queued' })
      .mockResolvedValueOnce({ status: 'queued' });
    const outcome = await startJobOrQueue('J9');
    expect(outcome).toEqual({ status: 'queued' });
    expect(submitOrQueueMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ kind: 'job-start', forceQueue: true, conflictOn409: true }),
    );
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
    expect(submitOrQueueMock.mock.calls[1][0]).toMatchObject({ id: 'unowned:J9:start:1' });
  });

  it('carries the odometer reading in the start body (live and queued alike)', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: {} })
      .mockResolvedValueOnce({ status: 'sent', data: START_DATA });
    await startJobOrQueue('J9', { visitKey: '1', currentMileage: 81204 });
    expect(submitOrQueueMock.mock.calls[1][0]).toMatchObject({ body: { currentMileage: 81204 } });
  });

  it('carries the dashboard check alongside the mileage', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: {} })
      .mockResolvedValueOnce({ status: 'sent', data: START_DATA });
    const reading = { odometer: 81204, energy: 'FUEL' as const, fuelEighths: 4, batteryPct: null, photoTakenAt: null, clientReadingId: 'rd_s' };
    await startJobOrQueue('J9', { currentMileage: 81204, reading });
    expect(submitOrQueueMock.mock.calls[1][0].body).toEqual({ currentMileage: 81204, reading });
  });

  it('carries the reading role so a queued replacement check replays as one', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: {} })
      .mockResolvedValueOnce({ status: 'sent', data: START_DATA });
    const reading = { odometer: 40100, energy: 'EV' as const, fuelEighths: null, batteryPct: 80, photoTakenAt: null, clientReadingId: 'rd_r' };
    await startJobOrQueue('J9', { reading, readingRole: 'REPLACEMENT' });
    expect(submitOrQueueMock.mock.calls[1][0].body).toEqual({ reading, readingRole: 'REPLACEMENT' });
  });

  it('sends an empty start body when no reading is given (recovery lane)', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: {} })
      .mockResolvedValueOnce({ status: 'sent', data: START_DATA });
    await startJobOrQueue('J9');
    expect(submitOrQueueMock.mock.calls[1][0].body).toEqual({});
  });

  it('propagates a server rejection (403 / 409) unchanged', async () => {
    const err = Object.assign(new Error('Replacement decision pending'), { status: 409 });
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: {} })
      .mockRejectedValueOnce(err);
    await expect(startJobOrQueue('J9')).rejects.toBe(err);
  });

  it('aborts before attempting start when the check-in itself is rejected', async () => {
    const err = new MobileApiError('Only the assigned SRT can start this job', 403);
    submitOrQueueMock.mockRejectedValueOnce(err);
    await expect(startJobOrQueue('J9')).rejects.toBe(err);
    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);
  });

  it('throws a 409 MobileApiError when a live start hits a pending replacement decision', async () => {
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'sent', data: { success: true } })
      .mockResolvedValueOnce({ status: 'conflict' });
    let caught: unknown;
    try {
      await startJobOrQueue('J9');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(MobileApiError);
    expect((caught as MobileApiError).status).toBe(409);
  });
});
