/**
 * sw-replay.js — offline voucher signing (Task 2.3): the worker mirrors
 * queue.ts — photo → sign → generate order via waitsFor, and a 409
 * SIGNATURE_PENDING is "not yet" (kept, not set aside, not dropped).
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { idbStorage } from './idbStorage';
import { clearQueue, enqueue, listQueued } from './queue';
import { MIRRORED_TOKEN_KEY } from '@/lib/mobile/sessionMirror';

vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner' }));

const SW_REPLAY_PATH = path.resolve(process.cwd(), 'public/sw-replay.js');

interface SwReplayEvent {
  tag: string;
  waitUntil: (p: Promise<unknown>) => void;
}
interface SwReplayModule {
  replay: () => Promise<{ incomplete: boolean }>;
  SYNC_TAG: string;
  MAX_ITEMS_PER_SYNC: number;
}

/** Loads (or re-loads) sw-replay.js into the global scope with a fresh `self`, capturing whatever `sync` listener it registers. */
async function loadSwReplay(): Promise<{
  swReplay: SwReplayModule;
  syncHandlers: Array<(event: SwReplayEvent) => void>;
  syncRegister: ReturnType<typeof vi.fn>;
}> {
  const syncHandlers: Array<(event: SwReplayEvent) => void> = [];
  const syncRegister = vi.fn().mockResolvedValue(undefined);
  const fakeSelf = {
    registration: { sync: { register: syncRegister } },
    addEventListener: (type: string, handler: (event: SwReplayEvent) => void) => {
      if (type === 'sync') syncHandlers.push(handler);
    },
  };
  (globalThis as unknown as { self: unknown }).self = fakeSelf;
  // Cache-bust: a fresh query string forces Node's module loader to
  // re-evaluate the file (re-running its top-level `self.addEventListener`
  // call against THIS test's fresh `fakeSelf`) instead of reusing a cached
  // module from an earlier test.
  const url = `${pathToFileURL(SW_REPLAY_PATH).href}?t=${Date.now()}-${Math.random()}`;
  await import(/* @vite-ignore */ url);
  const swReplay = (fakeSelf as unknown as { __swReplay: SwReplayModule }).__swReplay;
  return { swReplay, syncHandlers, syncRegister };
}

const T0 = Date.now();
const png = { id: 'png-1', url: '/api/mobile/photos', method: 'POST', body: { fields: { clientPhotoId: 'png-1' } }, kind: 'mobile-photo', createdAt: T0 };
const sign = {
  id: 'sign-1', url: '/api/mobile/voucher-forms/42/sign', method: 'POST',
  body: { slotKey: 'open-hirer', name: 'Tan', clientSignatureId: 'cs-1', signatureClientPhotoId: 'png-1' },
  kind: 'voucher-sign', createdAt: T0 + 1, conflictOn409: true, waitsFor: 'png-1',
};
const generate = {
  id: 'gen-1', url: '/api/mobile/voucher-forms/42/generate', method: 'POST',
  body: { awaitSignatures: true }, kind: 'voucher-generate', createdAt: T0 + 2, waitsFor: 'sign-1',
};
const res = (status: number, body: Record<string, unknown> = {}) => new Response(JSON.stringify({ success: status < 300, ...body }), { status });

beforeEach(async () => {
  await clearQueue();
  await idbStorage.setItem(MIRRORED_TOKEN_KEY, 'e30.eyJzdWIiOiJ0ZXN0LW93bmVyIiwidHlwZSI6Im1vYmlsZSJ9.signature');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('sw-replay: offline voucher signing', () => {
  it('replays photo → sign → generate in order', async () => {
    await enqueue(png, { requestSync: false });
    await enqueue(sign, { requestSync: false });
    await enqueue(generate, { requestSync: false });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(200, { data: {} }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual([
      '/api/mobile/photos', '/api/mobile/voucher-forms/42/sign', '/api/mobile/voucher-forms/42/generate',
    ]);
    expect(await listQueued()).toEqual([]);
  });

  it('holds the sign while its PNG failed transiently this pass', async () => {
    await enqueue(png, { requestSync: false });
    await enqueue(sign, { requestSync: false });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(503));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await listQueued()).map((i) => i.id)).toEqual(['png-1', 'sign-1']);
  });

  it('SIGNATURE_PENDING keeps the sign and the generate queued (not failed, not dropped)', async () => {
    await enqueue({ ...sign, waitsFor: undefined }, { requestSync: false });
    await enqueue({ ...generate, waitsFor: undefined }, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(409, { code: 'SIGNATURE_PENDING' }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    const items = await listQueued();
    expect(items.map((i) => [i.id, i.failed ?? false, i.lastStatus, i.transientTries])).toEqual([
      ['sign-1', false, 409, 1], ['gen-1', false, 409, 1],
    ]);
  });

  it('vehicle-condition: ID_CONFLICT adopts the server id once (worker mirror); SECTION_LOCKED is set aside', async () => {
    const put = {
      id: 'cond-1', url: '/api/mobile/voucher-forms/42/conditions/close', method: 'PUT', body: { id: 'c-1', marks: [] },
      kind: 'vehicle-condition', createdAt: T0, conflictOn409: true, adoptExistingIdOnce: true,
    };
    await enqueue(put, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'ID_CONFLICT', existingId: 'srv-1' }));
    let { swReplay } = await loadSwReplay();
    await swReplay.replay();
    const [adopted] = await listQueued();
    expect(adopted.body).toEqual({ id: 'srv-1', marks: [] });
    expect(adopted.adoptExistingIdOnce).toBeUndefined();
    expect(adopted.failed).toBeUndefined();

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'SECTION_LOCKED' }));
    ({ swReplay } = await loadSwReplay());
    await swReplay.replay();
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastError: 'Not saved — that part of the voucher was signed and is locked' });
  });

  it('a sign refused WALKAROUND_INCOMPLETE is set aside with the same message as the page (worker mirror)', async () => {
    const { WALKAROUND_INCOMPLETE_QUEUE_MESSAGE } = await import('./conflict409');
    await enqueue({ ...sign, waitsFor: undefined }, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'WALKAROUND_INCOMPLETE' }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastError: WALKAROUND_INCOMPLETE_QUEUE_MESSAGE });
  });

  it('a sign refused STAGE_INCOMPLETE is set aside with the same message as the page (worker mirror)', async () => {
    const { STAGE_INCOMPLETE_QUEUE_MESSAGE } = await import('./conflict409');
    await enqueue({ ...sign, waitsFor: undefined }, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'STAGE_INCOMPLETE' }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastError: STAGE_INCOMPLETE_QUEUE_MESSAGE });
  });

  it('caps SIGNATURE_PENDING: PNG set aside → sign + generate set aside; 24 h pending → set aside', async () => {
    await enqueue({ ...png, failed: true, lastStatus: 413 }, { requestSync: false });
    await enqueue(sign, { requestSync: false });
    await enqueue(generate, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(409, { code: 'SIGNATURE_PENDING' }));
    let { swReplay } = await loadSwReplay();
    await swReplay.replay();
    const byId = Object.fromEntries((await listQueued()).map((i) => [i.id, i]));
    expect(byId['sign-1']).toMatchObject({ failed: true, lastError: "The signature photo didn't upload — open the voucher and sign again" });
    expect(byId['gen-1']).toMatchObject({ failed: true, lastError: "Waiting for a signature that didn't sync" });

    await clearQueue();
    await enqueue({ ...sign, waitsFor: undefined, pendingSince: Date.now() - 24 * 60 * 60 * 1000 - 1 }, { requestSync: false });
    ({ swReplay } = await loadSwReplay());
    await swReplay.replay();
    expect((await listQueued())[0]).toMatchObject({ failed: true });
  });

  it('STAGE_INCOMPLETE while the voucher draft is still queued: the sign waits (worker mirror of queue.ts)', async () => {
    const { STAGE_WAITING_QUEUE_MESSAGE } = await import('./conflict409');
    const draft = {
      id: 'draft-42', url: '/api/mobile/voucher-forms/42', method: 'PATCH', body: { formData: {} },
      kind: 'voucher-draft', createdAt: T0 - 5, conflictOn409: true, keepPosition: true,
    };
    await enqueue(draft, { requestSync: false });
    await enqueue({ ...sign, waitsFor: undefined }, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(503)).mockResolvedValueOnce(res(409, { code: 'STAGE_INCOMPLETE' }));
    let { swReplay } = await loadSwReplay();
    await swReplay.replay();
    const kept = (await listQueued()).find((i) => i.id === 'sign-1');
    expect(kept).toMatchObject({ lastStatus: 409, lastError: STAGE_WAITING_QUEUE_MESSAGE, transientTries: 1 });
    expect(kept?.failed).toBeUndefined();
    expect(kept?.retries).toBeUndefined();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(200, { data: {} }));
    ({ swReplay } = await loadSwReplay());
    await swReplay.replay();
    expect(await listQueued()).toEqual([]);
  });

  it('STAGE_INCOMPLETE with the draft set aside, and on an unrelated item, is set aside exactly as before (worker mirror)', async () => {
    const { STAGE_INCOMPLETE_QUEUE_MESSAGE } = await import('./conflict409');
    await enqueue({ id: 'draft-42', url: '/api/mobile/voucher-forms/42', method: 'PATCH', body: {}, kind: 'voucher-draft', createdAt: T0 - 5, failed: true }, { requestSync: false });
    await enqueue({ ...sign, waitsFor: undefined }, { requestSync: false });
    await enqueue({ id: 'x-1', url: '/api/mobile/other/42', method: 'POST', body: {}, kind: 'other', createdAt: T0 + 3, conflictOn409: true }, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(409, { code: 'STAGE_INCOMPLETE' }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    const byId = Object.fromEntries((await listQueued()).map((i) => [i.id, i]));
    expect(byId['sign-1']).toMatchObject({ failed: true, lastError: STAGE_INCOMPLETE_QUEUE_MESSAGE });
    expect(byId['x-1']).toMatchObject({ failed: true, lastError: STAGE_INCOMPLETE_QUEUE_MESSAGE });
  });

  it('a queued condition save for the voucher holds the sign too (worker mirror)', async () => {
    const { STAGE_WAITING_QUEUE_MESSAGE } = await import('./conflict409');
    await enqueue({ ...sign, waitsFor: undefined }, { requestSync: false });
    await enqueue({ id: 'cond-42', url: '/api/mobile/voucher-forms/42/conditions/open', method: 'PUT', body: {}, kind: 'vehicle-condition', createdAt: T0 + 4, conflictOn409: true }, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'STAGE_INCOMPLETE' })).mockResolvedValueOnce(res(503));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    const kept = (await listQueued()).find((i) => i.id === 'sign-1');
    expect(kept).toMatchObject({ lastError: STAGE_WAITING_QUEUE_MESSAGE });
    expect(kept?.failed).toBeUndefined();
  });

  it('FORM_RETIRED on a queued sign is set aside with the old-form message (worker mirror)', async () => {
    const { FORM_RETIRED_MESSAGE } = await import('@/lib/vehicleVouchers/retired');
    await enqueue({ ...sign, waitsFor: undefined }, { requestSync: false });
    // As an older build queued it: no conflictOn409 on the generate.
    await enqueue({ ...generate, waitsFor: undefined }, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(409, { code: 'FORM_RETIRED' }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect((await listQueued()).map((i) => [i.id, i.failed, i.lastError])).toEqual([
      ['sign-1', true, FORM_RETIRED_MESSAGE], ['gen-1', true, FORM_RETIRED_MESSAGE],
    ]);
  });

  it('OPEN_VOUCHER_UNSIGNED is set aside with the server’s reason, never retried (worker mirror)', async () => {
    const { openVoucherUnsignedMessage } = await import('@/lib/vehicleVouchers/retired');
    const error = openVoucherUnsignedMessage('VF-000123', 'SPC9289U');
    await enqueue({ ...sign, waitsFor: undefined }, { requestSync: false });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(409, { code: 'OPEN_VOUCHER_UNSIGNED', error }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect((await listQueued()).map((i) => [i.id, i.failed, i.lastError])).toEqual([['sign-1', true, error]]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('another user’s unsent signature items are never sent by this session', async () => {
    await enqueue({ ...sign, waitsFor: undefined, ownerId: 'someone-else' }, { requestSync: false });
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('sw-replay: 409 SIGNATURES_MISSING on a queued Submit (worker mirror of queue.ts)', () => {
  const report = {
    id: 'crid-1', url: '/api/mobile/detailing-reports', method: 'POST',
    body: { clientReportId: 'crid-1', detailingJobId: 'job-1' },
    kind: 'detailing-report', createdAt: T0 + 5, conflictOn409: true, scope: 'detailing:job-1',
  };
  // Its own id: an earlier test leaves another owner's 'sign-1' in the store (clearQueue is owner-scoped).
  const pendingSign = { ...sign, id: 'sign-sm', waitsFor: undefined };
  const MISSING = { code: 'SIGNATURES_MISSING', error: 'Customer car · Out not signed', missing: ['Customer car · Out'] };

  it('waits while a voucher sign is still queued, then lands after it', async () => {
    const { SIGNATURES_WAITING_QUEUE_MESSAGE } = await import('./conflict409');
    await enqueue(pendingSign, { requestSync: false });
    await enqueue(report, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(503)).mockResolvedValueOnce(res(409, MISSING));
    let { swReplay } = await loadSwReplay();
    await swReplay.replay();
    const kept = (await listQueued()).find((i) => i.id === 'crid-1');
    expect(kept).toMatchObject({ lastStatus: 409, lastError: SIGNATURES_WAITING_QUEUE_MESSAGE, transientTries: 1 });
    expect(kept?.failed).toBeUndefined();
    expect(kept?.retries).toBeUndefined();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(200, { data: {} }));
    ({ swReplay } = await loadSwReplay());
    await swReplay.replay();
    expect(await listQueued()).toEqual([]);
  });

  it('no sign queued (or it was set aside): set aside with the server\'s reason', async () => {
    await enqueue({ ...pendingSign, failed: true }, { requestSync: false });
    await enqueue(report, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, MISSING));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect((await listQueued()).find((i) => i.id === 'crid-1')).toMatchObject({
      failed: true, lastStatus: 409, lastError: 'Customer car · Out not signed', lastCode: 'SIGNATURES_MISSING',
    });
  });

  it('a body with no reason text falls back to the same fixed line as the page', async () => {
    const { SIGNATURES_MISSING_QUEUE_MESSAGE } = await import('./conflict409');
    await enqueue(report, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'SIGNATURES_MISSING' }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastError: SIGNATURES_MISSING_QUEUE_MESSAGE });
  });
});
