// Offline voucher signing (Task 2.3) replay order + SIGNATURE_PENDING
// semantics against a real (fake) IndexedDB queue.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearQueue, enqueue, flushQueue, listQueued, resetBackoff, retryQueued, shouldWaitBeforeRetry } from './queue';
import {
  GENERATE_STALLED_MESSAGE, SECTION_LOCKED_QUEUE_MESSAGE, SIGNATURE_LOST_MESSAGE, SIGNATURE_PENDING_MAX_MS,
  STAGE_INCOMPLETE_QUEUE_MESSAGE, STAGE_WAITING_QUEUE_MESSAGE, WALKAROUND_INCOMPLETE_QUEUE_MESSAGE,
} from './conflict409';
import { FORM_RETIRED_MESSAGE } from '@/lib/vehicleVouchers/retired';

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

  it('a sign replayed while the server still lacks walk-around angles is set aside with its own message', async () => {
    await enqueue({ ...sign, waitsFor: undefined });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'WALKAROUND_INCOMPLETE', missing: ['BOOT'] }));
    await flushQueue(getToken);
    const [kept] = await listQueued();
    expect(kept).toMatchObject({ failed: true, lastStatus: 409, lastError: WALKAROUND_INCOMPLETE_QUEUE_MESSAGE });
  });

  it('a sign refused STAGE_INCOMPLETE is set aside with its own message', async () => {
    await enqueue({ ...sign, waitsFor: undefined });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'STAGE_INCOMPLETE', error: '3 answers still needed in Open rental: A, B, C' }));
    await flushQueue(getToken);
    const [kept] = await listQueued();
    expect(kept).toMatchObject({ failed: true, lastStatus: 409, lastError: STAGE_INCOMPLETE_QUEUE_MESSAGE });
    expect(STAGE_INCOMPLETE_QUEUE_MESSAGE).toMatch(/still missing/);
  });

  it('sign queued, then the draft queued again: the draft (kept in its original place) replays before the sign', async () => {
    const draft = { id: 'test-owner:voucher:42:draft', url: '/api/mobile/voucher-forms/42', method: 'PATCH', body: { formData: { a: 1 } }, kind: 'voucher-draft', createdAt: T0 - 5, keepPosition: true };
    await enqueue(draft);
    await enqueue({ ...sign, waitsFor: undefined });
    await enqueue({ ...draft, body: { formData: { a: 1, b: 2 } }, createdAt: T0 + 50 });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(200, { data: {} }));
    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual(['/api/mobile/voucher-forms/42', '/api/mobile/voucher-forms/42/sign']);
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))).toEqual({ formData: { a: 1, b: 2 } });
  });

  it('without keepPosition a re-queued item still moves to the tail (unchanged for other features)', async () => {
    const other = { id: 'o-1', url: '/api/mobile/other', method: 'POST', body: { v: 1 }, kind: 'other', createdAt: T0 - 5 };
    await enqueue(other);
    await enqueue({ ...sign, waitsFor: undefined });
    await enqueue({ ...other, body: { v: 2 }, createdAt: T0 + 50 });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(200, { data: {} }));
    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual(['/api/mobile/voucher-forms/42/sign', '/api/mobile/other']);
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

describe('SIGNATURE_PENDING is capped', () => {
  const pending = () => res(409, { code: 'SIGNATURE_PENDING' });

  it('PNG set aside → the sign is set aside at once, and the generate behind it too', async () => {
    await enqueue({ ...png, failed: true, lastStatus: 413 });
    await enqueue(sign);
    await enqueue(generate);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => pending());
    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual(['/api/mobile/voucher-forms/42/sign', '/api/mobile/voucher-forms/42/generate']);
    const byId = Object.fromEntries((await listQueued()).map((i) => [i.id, i]));
    expect(byId[sign.id]).toMatchObject({ failed: true, lastError: SIGNATURE_LOST_MESSAGE });
    expect(byId[generate.id]).toMatchObject({ failed: true, lastError: GENERATE_STALLED_MESSAGE });
  });

  it('pending for 24 h → set aside even without a lost predecessor; a fresh one keeps retrying', async () => {
    await enqueue({ ...sign, waitsFor: undefined, pendingSince: Date.now() - SIGNATURE_PENDING_MAX_MS - 1 });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => pending());
    await flushQueue(getToken);
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastError: SIGNATURE_LOST_MESSAGE });

    await clearQueue();
    resetBackoff();
    await enqueue({ ...sign, waitsFor: undefined });
    await flushQueue(getToken);
    const [kept] = await listQueued();
    expect(kept.failed).toBeUndefined();
    expect(typeof kept.pendingSince).toBe('number');
  });

  it('retrying any link from /m/sync re-queues the whole chain (PNG, sign, generate)', async () => {
    await enqueue({ ...png, failed: true, lastStatus: 413 });
    await enqueue({ ...sign, failed: true, lastStatus: 409, pendingSince: 1, lastError: SIGNATURE_LOST_MESSAGE });
    await enqueue({ ...generate, failed: true, lastStatus: 409, pendingSince: 1 });
    expect(await retryQueued(sign.id)).toBe('reset');
    const items = await listQueued();
    expect(items.map((i) => [i.id, i.failed ?? false, i.pendingSince ?? null])).toEqual([
      [png.id, false, null], [sign.id, false, null], [generate.id, false, null],
    ]);
  });
});

describe('STAGE_INCOMPLETE while the voucher\'s own data is still queued (final review I4)', () => {
  const draft = {
    id: 'test-owner:voucher:42:draft', url: '/api/mobile/voucher-forms/42', method: 'PATCH', body: { formData: { 'open.time': '09:30' } },
    kind: 'voucher-draft', createdAt: T0 - 5, conflictOn409: true, keepPosition: true,
  };
  const condition = {
    id: 'cond-open', url: '/api/mobile/voucher-forms/42/conditions/open', method: 'PUT', body: { id: 'c-1', odometerKm: 1200 },
    kind: 'vehicle-condition', createdAt: T0 - 4, conflictOn409: true,
  };
  const incomplete = () => res(409, { code: 'STAGE_INCOMPLETE', error: '1 answer still needed in Open rental: Time out', sectionKey: 'open' });
  const lone = { ...sign, waitsFor: undefined };

  it('draft 503, then the sign 409 STAGE_INCOMPLETE in the same pass: the sign waits (kept, not set aside, no retry count), then lands', async () => {
    await enqueue(draft);
    await enqueue(lone);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(503)).mockResolvedValueOnce(incomplete());
    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual(['/api/mobile/voucher-forms/42', '/api/mobile/voucher-forms/42/sign']);
    const kept = Object.fromEntries((await listQueued()).map((i) => [i.id, i]));
    expect(kept[sign.id]).toMatchObject({ lastStatus: 409, lastError: STAGE_WAITING_QUEUE_MESSAGE, transientTries: 1 });
    expect(kept[sign.id].failed).toBeUndefined();
    expect(kept[sign.id].retries).toBeUndefined();

    resetBackoff();
    fetchMock.mockReset().mockImplementation(async () => res(200, { data: {} }));
    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual(['/api/mobile/voucher-forms/42', '/api/mobile/voucher-forms/42/sign']);
    expect(await listQueued()).toEqual([]);
  });

  it('a queued condition save for the voucher holds it the same way (readings still to sync)', async () => {
    await enqueue(condition);
    await enqueue(lone);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(503)).mockResolvedValueOnce(incomplete());
    await flushQueue(getToken);
    const kept = (await listQueued()).find((i) => i.id === sign.id);
    expect(kept).toMatchObject({ lastError: STAGE_WAITING_QUEUE_MESSAGE });
    expect(kept?.failed).toBeUndefined();
  });

  it('once the draft is set aside nothing can supply the answers: the sign is set aside with the stage message', async () => {
    await enqueue({ ...draft, failed: true, lastStatus: 409 });
    await enqueue(lone);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(incomplete());
    await flushQueue(getToken);
    expect((await listQueued()).find((i) => i.id === sign.id)).toMatchObject({ failed: true, lastError: STAGE_INCOMPLETE_QUEUE_MESSAGE });
  });

  it('a draft of ANOTHER voucher does not hold it', async () => {
    await enqueue({ ...draft, id: 'd-43', url: '/api/mobile/voucher-forms/43', createdAt: T0 + 10 });
    await enqueue(lone);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(incomplete()).mockResolvedValueOnce(res(503));
    await flushQueue(getToken);
    expect((await listQueued()).find((i) => i.id === sign.id)).toMatchObject({ failed: true, lastError: STAGE_INCOMPLETE_QUEUE_MESSAGE });
  });

  it('other queue users are unaffected: a conflictOn409 item is still set aside, a plain one still dropped', async () => {
    const opted = { id: 'x-1', url: '/api/mobile/other/42', method: 'POST', body: {}, kind: 'other', createdAt: T0 + 1, conflictOn409: true };
    const plain = { id: 'x-2', url: '/api/mobile/plain', method: 'POST', body: {}, kind: 'plain', createdAt: T0 + 2 };
    await enqueue({ ...draft, createdAt: T0 + 9 });
    await enqueue(opted);
    await enqueue(plain);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(incomplete()).mockResolvedValueOnce(incomplete()).mockResolvedValueOnce(res(503));
    await flushQueue(getToken);
    const byId = Object.fromEntries((await listQueued()).map((i) => [i.id, i]));
    expect(byId['x-1']).toMatchObject({ failed: true, lastError: STAGE_INCOMPLETE_QUEUE_MESSAGE });
    expect(byId['x-2']).toBeUndefined();
  });
});

describe('a voucher started on an old form (final review T-c)', () => {
  const retired = () => res(409, { code: 'FORM_RETIRED', error: FORM_RETIRED_MESSAGE });

  it('a queued sign, draft or generate is set aside with the old-form message — never dropped as if sent', async () => {
    const draft = { id: 'd-1', url: '/api/mobile/voucher-forms/42', method: 'PATCH', body: {}, kind: 'voucher-draft', createdAt: T0 - 5, conflictOn409: true };
    await enqueue(draft);
    await enqueue({ ...sign, waitsFor: undefined });
    await enqueue({ ...generate, waitsFor: undefined, conflictOn409: true });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => retired());
    await flushQueue(getToken);
    const items = await listQueued();
    expect(items.map((i) => [i.id, i.failed, i.lastError])).toEqual([
      ['d-1', true, FORM_RETIRED_MESSAGE], [sign.id, true, FORM_RETIRED_MESSAGE], [generate.id, true, FORM_RETIRED_MESSAGE],
    ]);
    expect(FORM_RETIRED_MESSAGE).toBe("This voucher was started on an old form and can't be continued. Start a new one.");
  });

  it('a generate queued by an older build (no conflictOn409) is set aside too, never dropped as sent', async () => {
    await enqueue({ ...generate, waitsFor: undefined });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => retired());
    await flushQueue(getToken);
    expect((await listQueued())[0]).toMatchObject({ id: generate.id, failed: true, lastError: FORM_RETIRED_MESSAGE });
  });
});
