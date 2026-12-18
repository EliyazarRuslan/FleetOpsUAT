// Offline rental-agreement signing: replay order, SIGNATURE_PENDING retry and
// set-aside lines for refused agreement writes, against a real (fake) IndexedDB queue.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearQueue, enqueue, flushQueue, listQueued, resetBackoff } from './queue';
import { AGREEMENT_CONFLICT_MESSAGES, AGREEMENT_SIGNATURE_LOST_MESSAGE, SIGNATURE_PENDING_MAX_MS } from './conflict409';
import { flushSigningFor } from '@/app/m/(app)/assignments/detailing/_lib/agreementOfflineSign';

vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner', ownerScopedKey: (k: string) => `test-owner:${k}` }));
vi.mock('@/lib/mobile/client', async (orig) => ({ ...(await orig<object>()), getMobileToken: () => 'tok' }));

const getToken = () => 'tok';
const T0 = Date.now();
const BASE = '/api/mobile/assignments/JOB-1/agreement-signing';

// Shaped as agreementOfflineSign.ts queues them.
const png = { id: 'png-1', url: '/api/mobile/photos', method: 'POST', body: { fields: { clientPhotoId: 'png-1' } }, kind: 'mobile-photo', createdAt: T0 };
const sign = {
  id: 'test-owner:agreement-sign:cs-1', url: `${BASE}/sign`, method: 'POST',
  body: { signingId: 'sig1', clientSignId: 'cs-1', signatureClientPhotoId: 'png-1', name: 'Tan' },
  kind: 'agreement-sign', createdAt: T0 + 1, conflictOn409: true, waitsFor: 'png-1',
};
const unable = {
  id: 'test-owner:agreement-unable:u-1', url: `${BASE}/unable`, method: 'POST',
  body: { signingId: 'sig1', clientId: 'u-1', reason: 'customer_refused' },
  kind: 'agreement-unable', createdAt: T0 + 2, conflictOn409: true,
};

const res = (status: number, body: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ success: status < 300, ...body }), { status });
const urls = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => String(c[0]));

beforeEach(async () => {
  await clearQueue();
  resetBackoff();
});
afterEach(() => vi.restoreAllMocks());

describe('queued agreement sign', () => {
  it('waits for its PNG, then lands', async () => {
    await enqueue(png);
    await enqueue(sign);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(503));
    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual(['/api/mobile/photos']);

    resetBackoff();
    fetchMock.mockReset().mockImplementation(async () => res(200, { data: {} }));
    await flushQueue(getToken);
    expect(urls(fetchMock)).toEqual(['/api/mobile/photos', `${BASE}/sign`]);
    expect(await listQueued()).toEqual([]);
  });

  it('SIGNATURE_PENDING is "not yet": kept and retried, never set aside', async () => {
    await enqueue({ ...sign, waitsFor: undefined });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'SIGNATURE_PENDING' }));
    await flushQueue(getToken);
    const [kept] = await listQueued();
    expect(kept).toMatchObject({ lastStatus: 409, transientTries: 1 });
    expect(kept.failed).toBeUndefined();
  });

  it.each(Object.entries(AGREEMENT_CONFLICT_MESSAGES))('%s → set aside with its line', async (code, message) => {
    await enqueue({ ...sign, waitsFor: undefined });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code }));
    await flushQueue(getToken);
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastStatus: 409, lastError: message, lastCode: code });
  });

  it('AGREEMENT_SIGN_REPLACED carries the exact copy', async () => {
    await enqueue({ ...sign, waitsFor: undefined });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'AGREEMENT_SIGN_REPLACED' }));
    await flushQueue(getToken);
    expect((await listQueued())[0].lastError)
      .toBe('The office replaced the agreement after it was signed. Ask the customer to sign the new one.');
  });

  it('a lost PNG sets the sign aside with the agreement line', async () => {
    await enqueue({ ...png, failed: true, lastStatus: 413 });
    await enqueue(sign);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(409, { code: 'SIGNATURE_PENDING' }));
    await flushQueue(getToken);
    const kept = (await listQueued()).find((i) => i.id === sign.id);
    expect(kept).toMatchObject({ failed: true, lastError: AGREEMENT_SIGNATURE_LOST_MESSAGE });
    expect(AGREEMENT_SIGNATURE_LOST_MESSAGE).toBe('The signature image never uploaded. Open the agreement and sign again.');
  });
});

describe('queued agreement unable', () => {
  it('a refused unable is set aside, not dropped as dedupe', async () => {
    await enqueue(unable);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'AGREEMENT_SIGN_VOIDED' }));
    await flushQueue(getToken);
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastError: 'The office voided this agreement.' });
  });

  it('a replay answered 200 is removed', async () => {
    await enqueue(unable);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(200, { data: { signing: { status: 'unable' } } }));
    await flushQueue(getToken);
    expect(await listQueued()).toEqual([]);
  });
});

describe('flushSigningFor against the real queue', () => {
  it('sends a sign whose PNG is inside a transient backoff window (Delivered press)', async () => {
    await enqueue(png);
    await enqueue(sign);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(503));
    await flushQueue(getToken); // the PNG hits a 503 and backs off
    fetchMock.mockReset().mockImplementation(async () => res(200, { data: {} }));
    expect(await flushSigningFor('JOB-1')).toBe('clear');
    expect(urls(fetchMock)).toEqual(['/api/mobile/photos', `${BASE}/sign`]);
  });

  it('a sign that sorts ahead of its PNG (same createdAt) still goes in the same press', async () => {
    await enqueue({ ...png, id: 'zz-png', createdAt: T0 });
    await enqueue({ ...sign, id: 'aa-sign', createdAt: T0, waitsFor: 'zz-png' });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(200, { data: {} }));
    expect(await flushSigningFor('JOB-1')).toBe('clear');
    expect(urls(fetchMock)).toEqual(['/api/mobile/photos', `${BASE}/sign`]);
  });

  it('offline: pending, nothing lost', async () => {
    await enqueue({ ...sign, waitsFor: undefined });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await flushSigningFor('JOB-1')).toBe('pending');
    expect(await listQueued()).toHaveLength(1);
  });
});

describe('queued agreement sign — 24 h cap', () => {
  it('SIGNATURE_PENDING for 24 h sets the sign aside with the agreement line', async () => {
    await enqueue({ ...sign, waitsFor: undefined, pendingSince: Date.now() - SIGNATURE_PENDING_MAX_MS - 1 });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'SIGNATURE_PENDING' }));
    await flushQueue(getToken);
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastError: AGREEMENT_SIGNATURE_LOST_MESSAGE });
  });

  it('NOT_OPEN_RENTAL carries the exact copy', async () => {
    await enqueue(unable);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'AGREEMENT_SIGN_NOT_OPEN_RENTAL' }));
    await flushQueue(getToken);
    expect((await listQueued())[0].lastError).toBe('This visit can no longer take the agreement signature.');
  });
});
