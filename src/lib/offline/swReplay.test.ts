/**
 * Unit tests for `public/sw-replay.js` — the Background Sync replay logic
 * loaded into the service worker via `importScripts('/sw-replay.js')` from
 * `public/sw.js`. Loaded here directly as a plain script (outside a real
 * service worker) against the SAME IndexedDB schema the page writes, using
 * the REAL page modules (`enqueue`, `idbStorage`) to seed it — see
 * `docs/superpowers/plans/2026-09-07-mobile-offline-phase2b.md`, Task 2.
 *
 * `self.addEventListener` is stubbed (not a real EventTarget — plain Node has
 * no such global) purely to CAPTURE the `sync` handler the script registers
 * at load time, so a test can invoke it directly with a synthetic event
 * shaped like `{ tag, waitUntil }` instead of needing a real dispatch
 * mechanism.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { idbStorage } from './idbStorage';
import { clearQueue, enqueue, listQueued, removeQueued } from './queue';
import { MIRRORED_TOKEN_KEY } from '@/lib/mobile/sessionMirror';

const SW_REPLAY_PATH = path.resolve(process.cwd(), 'public/sw-replay.js');
const DRAINED_SCOPES_KEY = 'fleetops_drained_scopes';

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

function makeItem(id: string, overrides: Partial<Parameters<typeof enqueue>[0]> = {}) {
  return {
    id,
    url: `/api/mobile/things/${id}`,
    method: 'POST',
    body: { hello: id },
    kind: 'thing',
    createdAt: Date.now() + Number(id.replace(/\D/g, '') || 0),
    ...overrides,
  };
}

beforeEach(async () => {
  await clearQueue();
  await idbStorage.removeItem(DRAINED_SCOPES_KEY);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('sw-replay: no session', () => {
  it('sends nothing when no token is mirrored', async () => {
    await enqueue(makeItem('a'));
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { swReplay } = await loadSwReplay();

    const result = await swReplay.replay();

    expect(result).toEqual({ incomplete: false });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await listQueued()).toHaveLength(1);
  });
});

describe('sw-replay: with a mirrored token', () => {
  beforeEach(async () => {
    await idbStorage.setItem(MIRRORED_TOKEN_KEY, 'e30.eyJzdWIiOiJ0ZXN0LW93bmVyIiwidHlwZSI6Im1vYmlsZSJ9.signature');
  });

  it('sends a queued item, deletes it on success, and appends its scope to the drained-scopes list', async () => {
    await enqueue(makeItem('a', { scope: 'breakdown:job-1' }));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));

    const { swReplay } = await loadSwReplay();
    const result = await swReplay.replay();

    expect(result).toEqual({ incomplete: false });
    expect(await listQueued()).toEqual([]);
    expect(await idbStorage.getItem(DRAINED_SCOPES_KEY)).toBe(JSON.stringify([{ ownerId: 'test-owner', scope: 'breakdown:job-1' }]));
  });

  it('does not clobber a fresh resubmission that reused the same id while the worker was mid-send', async () => {
    // Regression for the identity race a re-review found: the worker's
    // write-back (deleteItem/updateItem) must verify the record it is
    // about to touch is still the SAME one it claimed (same claimedUntil
    // stamp), not just present-by-id.
    await enqueue(makeItem('a', { body: { hello: 'original' }, scope: 'breakdown:job-1' }));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      // Simulated concurrent event: the runner discarded 'a' on /m/sync and
      // resubmitted the SAME form, re-enqueuing under the SAME id 'a' —
      // all while the worker's fetch for the original claimed record is in
      // flight.
      await removeQueued('a');
      await enqueue(makeItem('a', { body: { hello: 'resubmitted' } }));
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    const { swReplay } = await loadSwReplay();
    const result = await swReplay.replay();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(result).toEqual({ incomplete: false });
    const [item] = await listQueued();
    expect(item.body).toEqual({ hello: 'resubmitted' });
    expect(item.claimedUntil).toBeUndefined();
    // The stale claim's drain never happened — no scope was appended.
    expect(await idbStorage.getItem(DRAINED_SCOPES_KEY)).toBeNull();
  });

  it('sends the bearer token from the mirror', async () => {
    await enqueue(makeItem('a'));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));

    const { swReplay } = await loadSwReplay();
    await swReplay.replay();

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer e30.eyJzdWIiOiJ0ZXN0LW93bmVyIiwidHlwZSI6Im1vYmlsZSJ9.signature');
  });

  it('skips an item still held by another replayer (page or a concurrent sync)', async () => {
    await enqueue({ ...makeItem('a'), claimedUntil: Date.now() + 60_000 });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const { swReplay } = await loadSwReplay();
    const result = await swReplay.replay();

    expect(result).toEqual({ incomplete: false });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await listQueued()).toHaveLength(1);
  });

  it('bounded-retries a permanent 4xx three times, then sets the item aside as failed', async () => {
    await enqueue(makeItem('a'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status: 401 }));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { swReplay: pass1 } = await loadSwReplay();
    await pass1.replay();
    expect((await listQueued())[0].retries).toBe(1);
    expect((await listQueued())[0].failed).toBeUndefined();

    const { swReplay: pass2 } = await loadSwReplay();
    await pass2.replay();
    expect((await listQueued())[0].retries).toBe(2);

    const { swReplay: pass3 } = await loadSwReplay();
    await pass3.replay();
    const [afterThird] = await listQueued();
    expect(afterThird.retries).toBe(3);
    expect(afterThird.failed).toBe(true);
    expect(afterThird.claimedUntil).toBeUndefined();
    expect(warnSpy).toHaveBeenCalled();
  });

  it('keeps a transient 500 for the next pass, recording bookkeeping, and reports incomplete: false', async () => {
    await enqueue(makeItem('a'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('boom', { status: 500 }));

    const { swReplay } = await loadSwReplay();
    const result = await swReplay.replay();

    expect(result).toEqual({ incomplete: false });
    const [item] = await listQueued();
    expect(item.lastStatus).toBe(500);
    expect(item.lastError).toBe('boom');
    expect(item.attempts).toBe(1);
    expect(item.claimedUntil).toBeUndefined();
  });

  it('a SECTION_LOCKED 409 sets the item aside with the voucher-specific message (mirrors queue.ts)', async () => {
    await enqueue(makeItem('a', { conflictOn409: true, scope: 'voucher:7:draft' }));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, code: 'SECTION_LOCKED' }), { status: 409 }),
    );

    const { swReplay } = await loadSwReplay();
    await swReplay.replay();

    const [item] = await listQueued();
    expect(item.failed).toBe(true);
    expect(item.lastError).toBe('Not saved — that part of the voucher was signed and is locked');
  });

  it('sets a conflictOn409 item aside as failed on a 409, and does NOT append its scope to the drained-scopes list', async () => {
    await enqueue(makeItem('a', { conflictOn409: true, scope: 'voucher:7:draft' }));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: false }), { status: 409 }));

    const { swReplay } = await loadSwReplay();
    const result = await swReplay.replay();

    expect(result).toEqual({ incomplete: false });
    const [item] = await listQueued();
    expect(item.failed).toBe(true);
    expect(item.lastStatus).toBe(409);
    expect(item.lastError).toBe('Conflict — changed elsewhere');
    expect(item.claimedUntil).toBeUndefined();
    expect(await idbStorage.getItem(DRAINED_SCOPES_KEY)).toBeNull();
  });

  it('a plain 409 (no conflictOn409) keeps today\'s meaning in the worker too: removed, scope appended', async () => {
    await enqueue(makeItem('a', { scope: 'breakdown:job-1' }));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: false }), { status: 409 }));

    const { swReplay } = await loadSwReplay();
    const result = await swReplay.replay();

    expect(result).toEqual({ incomplete: false });
    expect(await listQueued()).toEqual([]);
    expect(await idbStorage.getItem(DRAINED_SCOPES_KEY)).toBe(JSON.stringify([{ ownerId: 'test-owner', scope: 'breakdown:job-1' }]));
  });

  it('reports incomplete: true and stops the batch on a network error', async () => {
    await enqueue(makeItem('a'));
    await enqueue(makeItem('b'));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const { swReplay } = await loadSwReplay();
    const result = await swReplay.replay();

    expect(result).toEqual({ incomplete: true });
    expect(await listQueued()).toHaveLength(2);
  });

  it('caps a batch at MAX_ITEMS_PER_SYNC, reports incomplete: true, and the sync handler re-registers the tag', async () => {
    for (let i = 0; i < 9; i++) {
      await enqueue(makeItem(`item${i}`));
    }
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));

    const { swReplay, syncHandlers, syncRegister } = await loadSwReplay();
    expect(swReplay.MAX_ITEMS_PER_SYNC).toBe(8);
    expect(syncHandlers).toHaveLength(1);

    // Drive the actual `sync` handler the module registered (its own single
    // `replay()` call inside — NOT a second direct call, which would just
    // finish off the one remaining item and report complete).
    let waited: Promise<unknown> = Promise.resolve();
    syncHandlers[0]({ tag: swReplay.SYNC_TAG, waitUntil: (p) => { waited = p; } });
    await waited;

    expect(await listQueued()).toHaveLength(1); // 9 queued, 8 sent.
    // Reports incomplete internally → the handler re-registers for another batch.
    expect(syncRegister).toHaveBeenCalledWith(swReplay.SYNC_TAG);
  });

  it('ignores a sync event for a different tag', async () => {
    const { syncHandlers, syncRegister } = await loadSwReplay();
    let waited: Promise<unknown> | undefined;
    syncHandlers[0]({ tag: 'some-other-tag', waitUntil: (p) => { waited = p; } });
    expect(waited).toBeUndefined();
    expect(syncRegister).not.toHaveBeenCalled();
  });
});

vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner' }));


describe('worker ownership boundaries', () => {
  const token = (owner: string) => `e30.${Buffer.from(JSON.stringify({ sub: owner, type: 'mobile' })).toString('base64url')}.signature`;

  it('skips other owners and ownerless legacy records, replaying only its token owner', async () => {
    await enqueue(makeItem('owned-a', { ownerId: 'A' }));
    await enqueue(makeItem('owned-b', { ownerId: 'B' }));
    await enqueue(makeItem('legacy-worker', { ownerId: null }));
    await idbStorage.setItem(MIRRORED_TOKEN_KEY, token('B'));
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/mobile/things/owned-b');
    expect(await listQueued('A')).toHaveLength(1);
    expect(await listQueued('B')).toEqual([]);
    await expect(enqueue(makeItem('legacy-worker'))).rejects.toThrow(/owner/);
    await clearQueue('A');
  });

  it('stops after the current A request when B logs in during replay', async () => {
    await enqueue(makeItem('switch-a1', { ownerId: 'A' }));
    await enqueue(makeItem('switch-a2', { ownerId: 'A' }));
    await idbStorage.setItem(MIRRORED_TOKEN_KEY, token('A'));
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      await idbStorage.setItem(MIRRORED_TOKEN_KEY, token('B'));
      return new Response('{}');
    });
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(await listQueued('A')).toEqual([expect.objectContaining({ id: 'switch-a2' })]);
    await clearQueue('A');
  });

  it('retains a rejected detailing report queued before conflictOn409 was set', async () => {
    await enqueue(makeItem('old-report', { url: '/api/mobile/detailing-reports', scope: 'detailing:old' }));
    await idbStorage.setItem(MIRRORED_TOKEN_KEY, token('test-owner'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"code":"JOB_COMPLETED"}', { status: 409 }));
    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect(await listQueued()).toEqual([expect.objectContaining({ id: 'old-report', failed: true, lastStatus: 409 })]);
    expect(await idbStorage.getItem(DRAINED_SCOPES_KEY)).toBeNull();
  });
});

describe('sw-replay: an item waiting for its predecessor', () => {
  beforeEach(async () => {
    await idbStorage.setItem(MIRRORED_TOKEN_KEY, 'e30.eyJzdWIiOiJ0ZXN0LW93bmVyIiwidHlwZSI6Im1vYmlsZSJ9.signature');
  });

  it('skips Start while its Depart is still queued after a 5xx', async () => {
    await enqueue(makeItem('d1', { url: '/api/mobile/assignments/J9/depart', kind: 'job-depart' }));
    await enqueue(makeItem('s2', { url: '/api/mobile/assignments/J9/start', kind: 'job-start', waitsFor: 'd1' }));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('down', { status: 503 }));

    const { swReplay } = await loadSwReplay();
    await swReplay.replay();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe('/api/mobile/assignments/J9/depart');
    expect(await listQueued()).toHaveLength(2);
  });

  it('releases Start after 3 Depart 5xx replays; the Depart stays queued', async () => {
    const now = Date.now();
    await enqueue(makeItem('d1', { url: '/api/mobile/assignments/J9/depart', kind: 'job-depart', createdAt: now }));
    await enqueue(makeItem('s2', { url: '/api/mobile/assignments/J9/start', kind: 'job-start', waitsFor: 'd1', createdAt: now + 1 }));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      (String(url).endsWith('/depart') ? new Response('down', { status: 503 }) : new Response('{}', { status: 200 })));

    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    await swReplay.replay();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await swReplay.replay();
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      '/api/mobile/assignments/J9/depart', '/api/mobile/assignments/J9/depart',
      '/api/mobile/assignments/J9/depart', '/api/mobile/assignments/J9/start',
    ]);
    expect((await listQueued()).map((i) => i.id)).toEqual(['d1']);
  });

  it('releases a Start queued more than 10 minutes ago', async () => {
    const old = Date.now() - 11 * 60_000;
    await enqueue(makeItem('d1', { url: '/api/mobile/assignments/J9/depart', kind: 'job-depart', createdAt: old }));
    await enqueue(makeItem('s2', { url: '/api/mobile/assignments/J9/start', kind: 'job-start', waitsFor: 'd1', createdAt: old + 1 }));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      (String(url).endsWith('/depart') ? new Response('down', { status: 503 }) : new Response('{}', { status: 200 })));

    const { swReplay } = await loadSwReplay();
    await swReplay.replay();
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(['/api/mobile/assignments/J9/depart', '/api/mobile/assignments/J9/start']);
  });
});

describe('sw-replay: 400 MILEAGE_BELOW_SERVICE (mirrors queue.ts)', () => {
  beforeEach(async () => {
    await idbStorage.setItem(MIRRORED_TOKEN_KEY, 'e30.eyJzdWIiOiJ0ZXN0LW93bmVyIiwidHlwZSI6Im1vYmlsZSJ9.signature');
  });

  it('keeps the report, sets it aside on the first refusal with the notice, and does not replay it again', async () => {
    await enqueue(makeItem('crid-1', { url: '/api/mobile/detailing-reports', kind: 'detailing-report', body: { currentMileage: 1200 } }));
    const body = JSON.stringify({ success: false, error: 'x', code: 'MILEAGE_BELOW_SERVICE', floorKm: 45000, currentMileage: 1200 });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(body, { status: 400 }));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { swReplay: pass1 } = await loadSwReplay();
    await pass1.replay();
    const [item] = await listQueued();
    expect(item).toMatchObject({
      id: 'crid-1',
      failed: true,
      lastStatus: 400,
      needsAttention: { code: 'MILEAGE_BELOW_SERVICE', currentKm: 1200, floorKm: 45000 },
      lastError: 'Current mileage 1,200 km is below the last service reading (45,000 km). Correct it and resubmit.',
    });
    expect(item.claimedUntil).toBeUndefined();

    const { swReplay: pass2 } = await loadSwReplay();
    await pass2.replay();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(await listQueued()).toHaveLength(1);
  });
});

