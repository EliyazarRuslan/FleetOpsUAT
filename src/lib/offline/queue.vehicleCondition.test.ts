// Vehicle-condition queue (Task 2.4) against a real (fake) IndexedDB queue.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearQueue, enqueue, flushQueue, listQueued, resetBackoff, shouldWaitBeforeRetry } from './queue';
import { SECTION_LOCKED_QUEUE_MESSAGE } from './conflict409';

vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner' }));

const getToken = () => 'tok';
const CID = '11111111-1111-4111-8111-111111111111';
const SRV = '99999999-9999-4999-8999-999999999999';
const put = (body: Record<string, unknown>, createdAt = Date.now()) => ({
  id: 'test-owner:condition:42:close', url: '/api/mobile/voucher-forms/42/conditions/close', method: 'PUT',
  body: { id: CID, odometerKm: 1500, ...body }, kind: 'vehicle-condition', createdAt, conflictOn409: true, adoptExistingIdOnce: true,
});
const res = (status: number, body: Record<string, unknown> = {}) => new Response(JSON.stringify({ success: status < 300, ...body }), { status });
const sentBodies = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => JSON.parse(String((c[1] as RequestInit).body)));

beforeEach(async () => {
  await clearQueue();
  resetBackoff();
});
afterEach(() => vi.restoreAllMocks());

describe('vehicle-condition queue items', () => {
  it('latest wins: a newer save for the same voucher + section replaces the older unsent one', async () => {
    await enqueue(put({ odometerKm: 1500 }));
    await enqueue(put({ odometerKm: 1600 }));
    const items = await listQueued();
    expect(items).toHaveLength(1);
    expect((items[0].body as { odometerKm: number }).odometerKm).toBe(1600);
  });

  it('SECTION_LOCKED → set aside with the voucher message', async () => {
    await enqueue(put({}));
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'SECTION_LOCKED' }));
    await flushQueue(getToken);
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastError: SECTION_LOCKED_QUEUE_MESSAGE });
  });

  it('ID_CONFLICT + existingId → adopts the server id once and retries; a second conflict is set aside', async () => {
    await enqueue(put({}));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'ID_CONFLICT', existingId: SRV }));
    await flushQueue(getToken);
    const [adopted] = await listQueued();
    expect(adopted.failed).toBeUndefined();
    expect(adopted.adoptExistingIdOnce).toBeUndefined();
    expect((adopted.body as { id: string }).id).toBe(SRV);

    fetchMock.mockResolvedValueOnce(res(409, { code: 'ID_CONFLICT', existingId: 'yet-another' }));
    await flushQueue(getToken);
    expect(sentBodies(fetchMock).map((b) => b.id)).toEqual([CID, SRV]);
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastStatus: 409 });
  });

  it('ID_CONFLICT then success: the adopted body lands and the item drains', async () => {
    await enqueue(put({}));
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(res(409, { code: 'ID_CONFLICT', existingId: SRV }))
      .mockResolvedValueOnce(res(200, { data: {} }));
    await flushQueue(getToken);
    await flushQueue(getToken);
    expect(sentBodies(fetchMock).map((b) => b.id)).toEqual([CID, SRV]);
    expect(await listQueued()).toEqual([]);
  });

  it('503 BUSY → kept with backoff, not set aside', async () => {
    await enqueue(put({}));
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(503, { code: 'BUSY' }));
    await flushQueue(getToken);
    const [kept] = await listQueued();
    expect(kept.failed).toBeUndefined();
    expect(kept.lastStatus).toBe(503);
    expect(shouldWaitBeforeRetry(kept.id, Date.now())).toBe(true);
  });
});
