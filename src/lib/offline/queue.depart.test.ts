// Early Job Depart + Start replay order against a real (fake) IndexedDB queue.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearQueue, enqueue, flushQueue, listQueued, resetBackoff, PREDECESSOR_MAX_TRIES, PREDECESSOR_MAX_WAIT_MS,
} from './queue';

vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner' }));

const getToken = () => 'tok';
const T0 = Date.now();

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

describe('a Depart stuck on 5xx does not hold Start forever', () => {
  const urls = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => c[0]);

  it('releases Start after the Depart has failed 3 times (the Depart stays queued)', async () => {
    const now = Date.now();
    await enqueue({ ...depart, createdAt: now });
    await enqueue({ ...start, createdAt: now + 1 });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      (url === depart.url ? res(503) : res(200)));

    await flushQueue(getToken);
    resetBackoff();
    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual([depart.url, depart.url]);
    resetBackoff();
    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual([depart.url, depart.url, depart.url, start.url]);
    const left = await listQueued();
    expect(left.map((i) => i.id)).toEqual([depart.id]);
    expect(left[0].failed).toBeFalsy();
  });

  it('releases a Start queued more than 10 minutes ago', async () => {
    const now = Date.now();
    await enqueue({ ...depart, createdAt: now - 11 * 60_000 });
    await enqueue({ ...start, createdAt: now - 11 * 60_000 + 1 });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      (url === depart.url ? res(503) : res(200)));
    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual([depart.url, start.url]);
  });

  it('still holds a fresh Start after a single Depart failure', async () => {
    const now = Date.now();
    await enqueue({ ...depart, createdAt: now });
    await enqueue({ ...start, createdAt: now + 1 });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(res(503));
    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual([depart.url]);
  });

  it('the worker uses the same limits', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'public/sw-replay.js'), 'utf8');
    const num = (name: string) => Number((new RegExp(`const ${name}\\s*=\\s*([\\d_]+)`).exec(src)?.[1] ?? 'NaN').replace(/_/g, ''));
    expect(num('PREDECESSOR_MAX_TRIES')).toBe(PREDECESSOR_MAX_TRIES);
    expect(num('PREDECESSOR_MAX_WAIT_MS')).toBe(PREDECESSOR_MAX_WAIT_MS);
    expect(PREDECESSOR_MAX_TRIES).toBe(3);
    expect(PREDECESSOR_MAX_WAIT_MS).toBe(10 * 60_000);
  });
});

