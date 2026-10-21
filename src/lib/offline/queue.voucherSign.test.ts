// Offline voucher signing (Task 2.3) replay order + SIGNATURE_PENDING
// semantics against a real (fake) IndexedDB queue.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearQueue, enqueue, flushQueue, listQueued, resetBackoff, shouldWaitBeforeRetry } from './queue';
import { SECTION_LOCKED_QUEUE_MESSAGE } from './conflict409';

vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner' }));

const getToken = () => 'tok';
const T0 = Date.now();

// Shaped exactly as voucherOfflineSign.ts queues them (the PNG body is a stand-in — no Blob needed here).
const png = { id: 'png-1', url: '/api/mobile/photos', method: 'POST', body: { fields: { clientPhotoId: 'png-1' } }, kind: 'mobile-photo', createdAt: T0 };
const sign = {
  id: 'test-owner:voucher-sign:cs-1', url: '/api/mobile/voucher-forms/42/sign', method: 'POST',
  body: { slotKey: 'open-hirer', name: 'Tan', clientSignatureId: 'cs-1', signatureClientPhotoId: 'png-1' },
  kind: 'voucher-sign', createdAt: T0 + 1, conflictOn409: true, waitsFor: 'png-1',
};
const generate = {
  id: 'test-owner:voucher:42:generate', url: '/api/mobile/voucher-forms/42/generate', method: 'POST',
  body: { awaitSignatures: true }, kind: 'voucher-generate', createdAt: T0 + 2, waitsFor: sign.id,
};

const res = (status: number, body: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ success: status < 300, ...body }), { status });
const urls = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => String(c[0]));

beforeEach(async () => {
  await clearQueue();
  resetBackoff();
});
afterEach(() => vi.restoreAllMocks());

describe('photo → sign → generate', () => {
  it('replays strictly in order and holds sign + generate while the PNG is backing off', async () => {
    await enqueue(png);
    await enqueue(sign);
    await enqueue(generate);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(503));

    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual(['/api/mobile/photos']);

    resetBackoff();
    fetchMock.mockReset().mockImplementation(async () => res(200, { data: {} }));
    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual([
      '/api/mobile/photos', '/api/mobile/voucher-forms/42/sign', '/api/mobile/voucher-forms/42/generate',
    ]);
    expect(await listQueued()).toEqual([]);
  });

  it('409 SIGNATURE_PENDING on a sign is "not yet": kept, not set aside, backed off, then lands', async () => {
    await enqueue(sign);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'SIGNATURE_PENDING' }));
    await flushQueue(getToken);
    const [kept] = await listQueued();
    expect(kept).toMatchObject({ id: sign.id, lastStatus: 409, transientTries: 1 });
    expect(kept.failed).toBeUndefined();
    expect(shouldWaitBeforeRetry(sign.id, Date.now())).toBe(true);

    resetBackoff();
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(200, { data: {} }));
    await flushQueue(getToken);
    expect(await listQueued()).toEqual([]);
  });

  it('a queued generate waiting on signs (SIGNATURE_PENDING) is retried, never dropped as dedupe', async () => {
    await enqueue({ ...generate, waitsFor: undefined });
    for (let i = 0; i < 4; i += 1) {
      resetBackoff();
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'SIGNATURE_PENDING' }));
      await flushQueue(getToken);
    }
    const [kept] = await listQueued();
    expect(kept).toMatchObject({ kind: 'voucher-generate', transientTries: 4 });
    expect(kept.failed).toBeUndefined();
  });

  it('a sign refused SECTION_LOCKED is set aside with the voucher message', async () => {
    await enqueue({ ...sign, waitsFor: undefined });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'SECTION_LOCKED' }));
    await flushQueue(getToken);
    const [kept] = await listQueued();
    expect(kept).toMatchObject({ failed: true, lastError: SECTION_LOCKED_QUEUE_MESSAGE });
  });

  it('replaying the same sign ×3 (lost responses) sends one stable body — the server dedupes on clientSignatureId', async () => {
    await enqueue({ ...sign, waitsFor: undefined });
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    for (let i = 0; i < 2; i += 1) {
      resetBackoff();
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await flushQueue(getToken);
    }
    fetchMock.mockResolvedValueOnce(res(200, { data: {} }));
    await flushQueue(getToken);
    const bodies = fetchMock.mock.calls.map((c) => JSON.parse(String((c[1] as RequestInit).body)));
    expect(bodies).toHaveLength(3);
    expect(new Set(bodies.map((b) => b.clientSignatureId))).toEqual(new Set(['cs-1']));
    expect(await listQueued()).toEqual([]);
  });
});
