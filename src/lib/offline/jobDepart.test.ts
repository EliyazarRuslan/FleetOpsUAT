import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ submitOrQueue: vi.fn(), listQueued: vi.fn() }));
vi.mock('./submitOrQueue', () => ({ submitOrQueue: m.submitOrQueue }));
vi.mock('./queue', () => ({ listQueued: m.listQueued }));

import { departIsQueued, departOrQueue, departQueueId } from './jobDepart';

const NOW = new Date('2026-10-14T00:12:00.000Z');
const SENT = { departedAt: NOW.toISOString(), state: 'ON_TIME', outcome: 'ON_TIME', capReached: false };

function setOnline(online: boolean) {
  vi.stubGlobal('navigator', { onLine: online });
}

beforeEach(() => {
  vi.clearAllMocks();
  setOnline(true);
});
afterEach(() => vi.unstubAllGlobals());

describe('departOrQueue', () => {
  it('sends a live tap with an empty body (the server clock decides) and a stable per-visit id', async () => {
    m.submitOrQueue.mockResolvedValue({ status: 'sent', data: SENT });
    const out = await departOrQueue('J9', { visitKey: '1', now: NOW });
    expect(out).toEqual({ status: 'sent', data: expect.objectContaining({ state: 'ON_TIME' }) });
    expect(m.submitOrQueue).toHaveBeenCalledTimes(1);
    expect(m.submitOrQueue).toHaveBeenCalledWith({
      id: 'unowned:J9:depart:1',
      url: '/api/mobile/assignments/J9/depart',
      body: {},
      kind: 'job-depart',
    });
  });

  it('queues an offline tap with its tap time, no network attempt', async () => {
    setOnline(false);
    m.submitOrQueue.mockResolvedValue({ status: 'queued' });
    expect(await departOrQueue('J9', { now: NOW })).toEqual({ status: 'queued', tappedAt: NOW.toISOString() });
    expect(m.submitOrQueue).toHaveBeenCalledTimes(1);
    expect(m.submitOrQueue).toHaveBeenCalledWith({
      id: 'unowned:J9:depart',
      url: '/api/mobile/assignments/J9/depart',
      body: { tappedAt: NOW.toISOString() },
      kind: 'job-depart',
      forceQueue: true,
      conflictOn409: true,
    });
  });

  it('re-queues a live tap that fell back to the queue with its tap time', async () => {
    m.submitOrQueue.mockResolvedValue({ status: 'queued' });
    expect(await departOrQueue('J9', { visitKey: '2', now: NOW })).toEqual({ status: 'queued', tappedAt: NOW.toISOString() });
    expect(m.submitOrQueue).toHaveBeenCalledTimes(2);
    expect(m.submitOrQueue.mock.calls[0][0]).toMatchObject({ body: {} });
    expect(m.submitOrQueue.mock.calls[1][0]).toEqual({
      id: 'unowned:J9:depart:2',
      url: '/api/mobile/assignments/J9/depart',
      body: { tappedAt: NOW.toISOString() },
      kind: 'job-depart',
      forceQueue: true,
      conflictOn409: true,
    });
  });

  it('passes a live server error through', async () => {
    m.submitOrQueue.mockRejectedValue(new Error('409'));
    await expect(departOrQueue('J9', { now: NOW })).rejects.toThrow('409');
  });
});

describe('departIsQueued', () => {
  it('finds a parked Depart for the visit', async () => {
    m.listQueued.mockResolvedValue([{ id: departQueueId('J9', '1') }]);
    expect(await departIsQueued('J9', '1')).toBe(true);
    expect(await departIsQueued('J9', '2')).toBe(false);
  });

  it('is false when the queue cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    m.listQueued.mockRejectedValue(new Error('no IndexedDB'));
    expect(await departIsQueued('J9')).toBe(false);
    vi.mocked(console.error).mockRestore();
  });
});
