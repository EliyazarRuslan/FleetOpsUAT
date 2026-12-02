// Sign gates: a queued Submit the server refuses 409 SIGNATURES_MISSING waits
// while a voucher sign is still queued (it can still land), else is set aside
// with the server's own reason — against a real (fake) IndexedDB queue.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearQueue, enqueue, flushQueue, listQueued, resetBackoff, retryQueued } from './queue';
import { SIGNATURES_MISSING_QUEUE_MESSAGE, SIGNATURES_WAITING_QUEUE_MESSAGE } from './conflict409';

vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner' }));

const getToken = () => 'tok';
const T0 = Date.now();

// Shaped as voucherOfflineSign.ts / sendDetailingReport.ts queue them.
const sign = {
  id: 'test-owner:voucher-sign:cs-1', url: '/api/mobile/voucher-forms/42/sign', method: 'POST',
  body: { slotKey: 'cust-out-customer', name: 'Tan', clientSignatureId: 'cs-1', signatureClientPhotoId: 'png-1' },
  kind: 'voucher-sign', createdAt: T0, conflictOn409: true,
};
const report = {
  id: 'crid-1', url: '/api/mobile/detailing-reports', method: 'POST',
  body: { clientReportId: 'crid-1', detailingJobId: 'job-1' },
  kind: 'detailing-report', createdAt: T0 + 1, conflictOn409: true, scope: 'detailing:job-1',
};
const MISSING = { code: 'SIGNATURES_MISSING', error: 'Customer car · Out not signed', missing: ['Customer car · Out'] };

const res = (status: number, body: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ success: status < 300, ...body }), { status });
const byId = async () => Object.fromEntries((await listQueued()).map((i) => [i.id, i]));

beforeEach(async () => {
  await clearQueue();
  resetBackoff();
});
afterEach(() => vi.restoreAllMocks());

describe('409 SIGNATURES_MISSING on a queued Submit', () => {
  it('waits while a voucher sign is still queued (kept, not set aside, no retry count), then lands after the sign', async () => {
    await enqueue(sign);
    await enqueue(report);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(503)).mockResolvedValueOnce(res(409, MISSING));

    await flushQueue(getToken);
    const kept = (await byId())[report.id];
    expect(kept).toMatchObject({ lastStatus: 409, lastError: SIGNATURES_WAITING_QUEUE_MESSAGE, transientTries: 1 });
    expect(kept.failed).toBeUndefined();
    expect(kept.retries).toBeUndefined();

    resetBackoff();
    fetchMock.mockReset().mockImplementation(async () => res(200, { data: {} }));
    await flushQueue(getToken);
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual(['/api/mobile/voucher-forms/42/sign', '/api/mobile/detailing-reports']);
    expect(await listQueued()).toEqual([]);
  });

  it('a sign still waiting on its PNG (SIGNATURE_PENDING) holds the Submit too', async () => {
    await enqueue(sign);
    await enqueue(report);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'SIGNATURE_PENDING' })).mockResolvedValueOnce(res(409, MISSING));
    await flushQueue(getToken);
    const items = await byId();
    expect(items[sign.id].failed).toBeUndefined();
    expect(items[report.id]).toMatchObject({ lastError: SIGNATURES_WAITING_QUEUE_MESSAGE });
    expect(items[report.id].failed).toBeUndefined();
  });

  it('no sign queued: set aside with the server\'s reason (not "Conflict — changed elsewhere")', async () => {
    await enqueue(report);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, MISSING));
    await flushQueue(getToken);
    expect((await byId())[report.id]).toMatchObject({ failed: true, lastStatus: 409, lastError: 'Customer car · Out not signed' });
  });

  it('the queued sign was set aside: nothing can supply it, so the Submit is set aside with the reason', async () => {
    await enqueue({ ...sign, failed: true });
    await enqueue(report);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, MISSING));
    await flushQueue(getToken);
    expect((await byId())[report.id]).toMatchObject({ failed: true, lastError: 'Customer car · Out not signed' });
  });

  it('a body with no reason text falls back to a fixed line', async () => {
    await enqueue(report);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'SIGNATURES_MISSING' }));
    await flushQueue(getToken);
    expect((await byId())[report.id]).toMatchObject({ failed: true, lastError: SIGNATURES_MISSING_QUEUE_MESSAGE });
  });

  it('other 409s on a queued Submit are unchanged (generic conflict)', async () => {
    await enqueue(sign);
    await enqueue(report);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(200, { data: {} })).mockResolvedValueOnce(res(409, { code: 'JOB_COMPLETED', error: 'done' }));
    await flushQueue(getToken);
    expect((await byId())[report.id]).toMatchObject({ failed: true, lastError: 'Conflict — changed elsewhere' });
  });

  it('records the conflict code on the set-aside item; a retry clears it and the Submit lands once signed', async () => {
    await enqueue(report);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, MISSING));
    await flushQueue(getToken);
    expect((await byId())[report.id]).toMatchObject({ failed: true, lastStatus: 409, lastCode: 'SIGNATURES_MISSING' });

    expect(await retryQueued(report.id, 'test-owner')).toBe('reset');
    const reset = (await byId())[report.id];
    expect(reset.failed).toBeUndefined();
    expect(reset.lastCode).toBeUndefined();

    fetchMock.mockReset().mockImplementation(async () => res(200, { data: {} }));
    await flushQueue(getToken);
    expect(await listQueued()).toEqual([]);
  });

  it('other set-aside conflicts record their code too (the row keeps them Discard-only)', async () => {
    await enqueue(report);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'JOB_COMPLETED', error: 'done' }));
    await flushQueue(getToken);
    expect((await byId())[report.id]).toMatchObject({ failed: true, lastCode: 'JOB_COMPLETED' });
  });
});
