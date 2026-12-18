/**
 * sw-replay.js — offline rental-agreement signing: the worker mirrors
 * queue.ts — PNG → sign order via waitsFor, SIGNATURE_PENDING is "not yet",
 * and refused agreement writes are set aside with the same lines as the page.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { idbStorage } from './idbStorage';
import { clearQueue, enqueue, listQueued } from './queue';
import { AGREEMENT_CONFLICT_MESSAGES, AGREEMENT_SIGNATURE_LOST_MESSAGE } from './conflict409';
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
const BASE = '/api/mobile/assignments/JOB-1/agreement-signing';
const png = { id: 'png-1', url: '/api/mobile/photos', method: 'POST', body: { fields: { clientPhotoId: 'png-1' } }, kind: 'mobile-photo', createdAt: T0 };
const sign = {
  id: 'sign-1', url: `${BASE}/sign`, method: 'POST',
  body: { signingId: 'sig1', clientSignId: 'cs-1', signatureClientPhotoId: 'png-1', name: 'Tan' },
  kind: 'agreement-sign', createdAt: T0 + 1, conflictOn409: true, waitsFor: 'png-1',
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

describe('sw-replay: offline agreement signing', () => {
  it('replays PNG → sign in order', async () => {
    await enqueue(png, { requestSync: false });
    await enqueue(sign, { requestSync: false });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(200, { data: {} }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual(['/api/mobile/photos', `${BASE}/sign`]);
    expect(await listQueued()).toEqual([]);
  });

  it('SIGNATURE_PENDING keeps the sign queued (not failed, not dropped)', async () => {
    await enqueue({ ...sign, waitsFor: undefined }, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'SIGNATURE_PENDING' }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    const [kept] = await listQueued();
    expect([kept.failed ?? false, kept.lastStatus, kept.transientTries]).toEqual([false, 409, 1]);
  });

  it.each(Object.entries(AGREEMENT_CONFLICT_MESSAGES))('%s → set aside with the same line as the page', async (code, message) => {
    await enqueue({ ...sign, waitsFor: undefined }, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastError: message });
  });

  it('a lost PNG sets the sign aside with the agreement line', async () => {
    await enqueue({ ...png, failed: true, lastStatus: 413 }, { requestSync: false });
    await enqueue(sign, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => res(409, { code: 'SIGNATURE_PENDING' }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect((await listQueued()).find((i) => i.id === 'sign-1')).toMatchObject({ failed: true, lastError: AGREEMENT_SIGNATURE_LOST_MESSAGE });
  });

  it('holds the sign while its PNG failed transiently', async () => {
    await enqueue(png, { requestSync: false });
    await enqueue(sign, { requestSync: false });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(503));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await listQueued()).map((i) => i.id)).toEqual(['png-1', 'sign-1']);
  });

  it('a refused unable is set aside, not dropped', async () => {
    await enqueue({
      id: 'unable-1', url: `${BASE}/unable`, method: 'POST', body: { signingId: 'sig1', clientId: 'u-1', reason: 'customer_refused' },
      kind: 'agreement-unable', createdAt: T0, conflictOn409: true,
    }, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'AGREEMENT_SIGN_VOIDED' }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastError: 'The office voided this agreement.' });
  });

  it('SIGNATURE_PENDING for 24 h sets the sign aside with the agreement line', async () => {
    const { SIGNATURE_PENDING_MAX_MS } = await import('./conflict409');
    await enqueue({ ...sign, waitsFor: undefined, pendingSince: Date.now() - SIGNATURE_PENDING_MAX_MS - 1 }, { requestSync: false });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(res(409, { code: 'SIGNATURE_PENDING' }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect((await listQueued())[0]).toMatchObject({ failed: true, lastError: AGREEMENT_SIGNATURE_LOST_MESSAGE });
  });
});
