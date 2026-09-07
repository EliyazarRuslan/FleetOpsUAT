/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installLocalStorageStub } from './testing/localStorageStub';

/**
 * `clientId.ts` keeps a module-level `swept` flag (sweep-once-per-page-load).
 * Reset the module registry before every test so each test starts with a
 * fresh, un-swept instance instead of bleeding state from earlier tests.
 */
let clientId: typeof import('./clientId');

beforeEach(async () => {
  installLocalStorageStub();
  vi.resetModules();
  clientId = await import('./clientId');
});

describe('getStableClientId', () => {
  it('returns the same id for the same scope across calls (survives a remount)', () => {
    const a = clientId.getStableClientId('breakdown:job-1');
    const b = clientId.getStableClientId('breakdown:job-1');
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(10);
  });

  it('returns different ids for different scopes', () => {
    expect(clientId.getStableClientId('breakdown:job-1')).not.toBe(
      clientId.getStableClientId('breakdown:job-2'),
    );
  });

  it('clearStableClientId forces a new id next time', () => {
    const first = clientId.getStableClientId('claim:new');
    clientId.clearStableClientId('claim:new');
    expect(clientId.getStableClientId('claim:new')).not.toBe(first);
  });

  it('stores under a namespaced key as JSON {id, ts}', () => {
    const id = clientId.getStableClientId('detailing:job-9');
    const raw = window.localStorage.getItem(clientId.stableClientIdKey('detailing:job-9'));
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw as string) as { id: string; ts: number };
    expect(parsed.id).toBe(id);
    expect(typeof parsed.ts).toBe('number');
  });

  it('still returns an id when localStorage is unavailable', () => {
    Object.defineProperty(window, 'localStorage', { value: undefined, configurable: true });
    expect(clientId.getStableClientId('claim:new')).toBeTruthy();
  });

  it('mints a fresh id once the default TTL has elapsed', () => {
    vi.useFakeTimers();
    try {
      const first = clientId.getStableClientId('breakdown:job-ttl');
      vi.setSystemTime(Date.now() + clientId.DEFAULT_CLIENT_ID_TTL_MS + 1);
      const second = clientId.getStableClientId('breakdown:job-ttl');
      expect(second).not.toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });

  it('exposes a 15-minute TTL constant for claim ids', () => {
    expect(clientId.CLAIM_CLIENT_ID_TTL_MS).toBe(15 * 60 * 1000);
  });

  it('a claim id minted with the short TTL expires well before the default TTL would', () => {
    vi.useFakeTimers();
    try {
      const first = clientId.getStableClientId('claim:new', clientId.CLAIM_CLIENT_ID_TTL_MS);
      vi.setSystemTime(Date.now() + clientId.CLAIM_CLIENT_ID_TTL_MS + 1);
      const second = clientId.getStableClientId('claim:new', clientId.CLAIM_CLIENT_ID_TTL_MS);
      expect(second).not.toBe(first);
      // ...but the same elapsed time would NOT have expired the default TTL.
      vi.setSystemTime(Date.now());
      const third = clientId.getStableClientId(
        'breakdown:job-longlived',
        clientId.DEFAULT_CLIENT_ID_TTL_MS,
      );
      vi.setSystemTime(Date.now() + clientId.CLAIM_CLIENT_ID_TTL_MS + 1);
      const fourth = clientId.getStableClientId(
        'breakdown:job-longlived',
        clientId.DEFAULT_CLIENT_ID_TTL_MS,
      );
      expect(fourth).toBe(third);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sweeps expired entries on the first call, and caps the surviving count at 50 (oldest first)', () => {
    vi.useFakeTimers();
    try {
      const base = Date.now();
      // Already-expired entry, seeded directly.
      window.localStorage.setItem(
        clientId.stableClientIdKey('breakdown:stale'),
        JSON.stringify({ id: 'stale-id', ts: base - clientId.DEFAULT_CLIENT_ID_TTL_MS - 1000 }),
      );
      // 55 fresh-but-aging entries (job-0 oldest .. job-54 newest) so the cap
      // trims the oldest 5 once the sweep runs.
      for (let i = 0; i < 55; i++) {
        window.localStorage.setItem(
          clientId.stableClientIdKey(`breakdown:job-${i}`),
          JSON.stringify({ id: `id-${i}`, ts: base - (55 - i) * 1000 }),
        );
      }

      // Triggers the sweep as a side effect of the very first call.
      clientId.getStableClientId('breakdown:trigger-sweep');

      expect(
        window.localStorage.getItem(clientId.stableClientIdKey('breakdown:stale')),
      ).toBeNull();
      for (let i = 0; i < 5; i++) {
        expect(
          window.localStorage.getItem(clientId.stableClientIdKey(`breakdown:job-${i}`)),
        ).toBeNull();
      }
      for (let i = 5; i < 55; i++) {
        expect(
          window.localStorage.getItem(clientId.stableClientIdKey(`breakdown:job-${i}`)),
        ).toBeTruthy();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('replaces a legacy bare-UUID value (pre-phase-2b, not JSON) with a fresh id, via the sweep', () => {
    const legacyKey = clientId.stableClientIdKey('breakdown:legacy');
    const legacyValue = '3f2b9d4a-1c5e-4f6a-8b2d-9e1a2c3d4e5f';
    window.localStorage.setItem(legacyKey, legacyValue);

    const id = clientId.getStableClientId('breakdown:legacy');

    // Unparsable as {id, ts} JSON, so getStableClientId can't reuse it — a
    // fresh id is minted, and the first-call sweep (which runs over every
    // prefixed key, including this scope's own) removes the unparsable
    // legacy entry rather than leaving it behind.
    expect(id).not.toBe(legacyValue);
    const raw = window.localStorage.getItem(legacyKey);
    expect(raw).not.toBe(legacyValue);
    const parsed = JSON.parse(raw as string) as { id: string; ts: number };
    expect(parsed.id).toBe(id);
  });

  it('sweeps only once per module load — an entry expired AFTER the first call survives a later call', () => {
    vi.useFakeTimers();
    try {
      // Triggers (and exhausts) the once-per-module-load sweep.
      clientId.getStableClientId('breakdown:first-call');

      // Seeded only now, already expired — the sweep that would remove it
      // has already run and won't run again this module instance.
      const key = clientId.stableClientIdKey('breakdown:seeded-after-sweep');
      window.localStorage.setItem(
        key,
        JSON.stringify({
          id: 'expired-id',
          ts: Date.now() - clientId.DEFAULT_CLIENT_ID_TTL_MS - 1000,
        }),
      );

      // An unrelated scope's call must not re-run the sweep.
      clientId.getStableClientId('breakdown:second-call');

      expect(window.localStorage.getItem(key)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('clearAllStableClientIds removes only prefixed keys, leaving unrelated storage alone', () => {
    clientId.getStableClientId('breakdown:job-1');
    clientId.getStableClientId('claim:new');
    window.localStorage.setItem('fleetops_mobile_token', 'tok-abc');

    clientId.clearAllStableClientIds();

    expect(
      window.localStorage.getItem(clientId.stableClientIdKey('breakdown:job-1')),
    ).toBeNull();
    expect(window.localStorage.getItem(clientId.stableClientIdKey('claim:new'))).toBeNull();
    expect(window.localStorage.getItem('fleetops_mobile_token')).toBe('tok-abc');
  });

  it('clearAllStableClientIds spares scopes passed in `keep`', () => {
    clientId.getStableClientId('breakdown:job-1');
    clientId.getStableClientId('detailing:job-2');
    clientId.getStableClientId('claim:new');

    // breakdown:job-1's write is still queued (e.g. set aside on a 401) —
    // logging out must not let a fresh id be minted for it before the queue
    // drains.
    clientId.clearAllStableClientIds(new Set(['breakdown:job-1']));

    expect(
      window.localStorage.getItem(clientId.stableClientIdKey('breakdown:job-1')),
    ).toBeTruthy();
    expect(
      window.localStorage.getItem(clientId.stableClientIdKey('detailing:job-2')),
    ).toBeNull();
    expect(window.localStorage.getItem(clientId.stableClientIdKey('claim:new'))).toBeNull();
  });

  it('warns on a suspicious scope but still returns an id', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const id = clientId.getStableClientId('breakdown:undefined');
    expect(id).toBeTruthy();
    expect(warnSpy).toHaveBeenCalledWith('[client id] suspicious scope', 'breakdown:undefined');
    warnSpy.mockRestore();
  });
});
