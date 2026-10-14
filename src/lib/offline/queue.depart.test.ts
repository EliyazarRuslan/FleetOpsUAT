// Early Job Depart + Start replay order against a real (fake) IndexedDB queue.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearQueue, enqueue, flushQueue, listQueued, resetBackoff } from './queue';

vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner' }));

const getToken = () => 'tok';
const T0 = 1_000_000;

const depart = {
  id: 'J9:depart:1', url: '/api/mobile/assignments/J9/depart', method: 'POST',
  body: { tappedAt: '2026-10-14T00:12:00.000Z' }, kind: 'job-depart', createdAt: T0, conflictOn409: true,
};
const start = {
  id: 'J9:start:1', url: '/api/mobile/assignments/J9/start', method: 'POST',
  body: {}, kind: 'job-start', createdAt: T0 + 1, conflictOn409: true, waitsFor: 'J9:depart:1',
};

const res = (status: number) => new Response(JSON.stringify({ success: status < 300, error: 'x' }), { status });

beforeEach(async () => {
  await clearQueue();
  resetBackoff();
});
afterEach(() => vi.restoreAllMocks());

describe('Depart then Start replay', () => {
  it('holds Start while the Depart is in a 5xx backoff, then sets the Depart aside on a 409 (not dropped)', async () => {
    await enqueue(depart);
    await enqueue(start);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(503));

    await flushQueue(getToken);
    // Depart got a 5xx and is backing off — Start must NOT go before it.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(depart.url);
    expect((await listQueued()).map((i) => i.id).sort()).toEqual([depart.id, start.id]);

    resetBackoff();
    fetchMock.mockResolvedValueOnce(res(409)).mockResolvedValueOnce(res(200));
    await flushQueue(getToken);
    const left = await listQueued();
    // The Depart is set aside for the sync screen; Start then went through.
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ id: depart.id, failed: true, lastStatus: 409 });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([depart.url, depart.url, start.url]);
  });

  it('sends Start in the same pass once the Depart lands', async () => {
    await enqueue(depart);
    await enqueue(start);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(res(200));
    expect(await flushQueue(getToken)).toEqual({ sent: 2, failed: 0 });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([depart.url, start.url]);
  });
});
