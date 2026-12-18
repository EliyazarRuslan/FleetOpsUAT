// @vitest-environment jsdom

/**
 * Regression test for Module G (offline phase 1): a shared phone must never
 * leak one mobile user's cached jobs into the next login. Covers both wipe
 * paths in `auth.tsx` — `logout()` and `setSession()` (a new session landing
 * on top of a stale one, e.g. SSO redirect or a second user logging in).
 */

import 'fake-indexeddb/auto';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { idbStorage } from '@/lib/offline/idbStorage';
import { QUERY_CACHE_KEY } from '@/lib/offline/queryPersistence';
import { enqueue, listQueued } from '@/lib/offline/queue';
import { MIRRORED_TOKEN_KEY } from './sessionMirror';
import { MobileAuthProvider } from './auth';
import { useMobileAuth } from './auth-context';
import type { MobileUser } from './types';

const TOKEN_KEY = 'fleetops_mobile_token';
const DRAINED_SCOPES_KEY = 'fleetops_drained_scopes';

/** This project's jsdom + Node combination ships no working `window.localStorage`
 * (jsdom now defers to Node's native Web Storage, which is gated behind a flag
 * this repo doesn't pass) — stub a minimal in-memory Storage so `auth.tsx`'s
 * `window.localStorage` calls (wrapped in try/catch there) actually run instead
 * of silently no-op'ing, and so the token-persistence assertion below is real. */
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
}

beforeEach(() => {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: createMemoryStorage(),
  });
});

const secondUser: MobileUser = {
  id: 'user-2',
  email: 'second@example.com',
  fullName: 'Second User',
  role: 'CCE',
};

/** Mounts the provider behind a real QueryClientProvider (the same context
 * `useQueryClient()` in auth.tsx reads from) with one persisted query already
 * cached in memory and a stale IndexedDB entry standing in for a previous
 * user's session. */
async function mount() {
  const queryClient = new QueryClient();
  queryClient.setQueryData(['mobile-assignments'], [{ id: 'job-1' }]);
  await idbStorage.setItem(QUERY_CACHE_KEY, '{"previousUser":true}');

  const { result } = renderHook(() => useMobileAuth(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <MobileAuthProvider>{children}</MobileAuthProvider>
      </QueryClientProvider>
    ),
  });

  return { queryClient, result };
}

/** `clearPersistedQueries()` is invoked as `void clearPersistedQueries()` in
 * auth.tsx (fire-and-forget) — give the IndexedDB delete a tick to land. */
async function flushIdb() {
  await new Promise((resolve) => setTimeout(resolve, 20));
}

describe('MobileAuthProvider cache hygiene', () => {
  it('logout wipes the in-memory query cache and the persisted IndexedDB entry', async () => {
    const { queryClient, result } = await mount();
    // Seed a stable client id as if a form was mid-fill when the user logged
    // out — a shared phone must not leak it to the next login.
    window.localStorage.setItem('fleetops_client_id:breakdown:job-1', JSON.stringify({ id: 'x', ts: Date.now() }));

    act(() => result.current.logout());
    await flushIdb();

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(await idbStorage.getItem(QUERY_CACHE_KEY)).toBeNull();
    expect(window.localStorage.getItem('fleetops_client_id:breakdown:job-1')).toBeTruthy();
  });

  it("a new session wipes the previous user's cache before storing the new identity", async () => {
    const { queryClient, result } = await mount();

    act(() => result.current.setSession({ token: 'e30.eyJzdWIiOiJ1c2VyLTIiLCJ0eXBlIjoibW9iaWxlIn0.signature', user: secondUser }));
    await flushIdb();

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(await idbStorage.getItem(QUERY_CACHE_KEY)).toBeNull();
    expect(window.localStorage.getItem(TOKEN_KEY)).toBe('e30.eyJzdWIiOiJ1c2VyLTIiLCJ0eXBlIjoibW9iaWxlIn0.signature');
  });

  it('logout retains client IDs without exposing them to another owner', async () => {
    const { result } = await mount();
    // breakdown:job-1's report is still queued (e.g. set aside on a 401,
    // awaiting the next login's retryAuthRejected) — logging out now must not
    // let a fresh id be minted for it before the queue drains.
    await enqueue({
      id: 'queued-report',
      url: '/api/mobile/assignments/job-1/report',
      method: 'POST',
      body: { hello: 'world' },
      kind: 'breakdown-report',
      createdAt: Date.now(),
      lastStatus: 401,
      scope: 'breakdown:job-1',
    });
    window.localStorage.setItem(
      'fleetops_client_id:breakdown:job-1',
      JSON.stringify({ id: 'kept', ts: Date.now() }),
    );
    window.localStorage.setItem(
      'fleetops_client_id:detailing:job-2',
      JSON.stringify({ id: 'cleared', ts: Date.now() }),
    );

    act(() => result.current.logout());

    await vi.waitFor(() => {
      expect(window.localStorage.getItem('fleetops_client_id:detailing:job-2')).toBeTruthy();
    });
    // Spared because its write is still in the queue.
    expect(window.localStorage.getItem('fleetops_client_id:breakdown:job-1')).toBeTruthy();
  });

  it('a new session gives auth-rejected offline items (401/403) another chance', async () => {
    const { result } = await mount();
    await enqueue({
      id: 'stale-report',
      ownerId: 'user-2',
      url: '/api/mobile/things/stale-report',
      method: 'POST',
      body: { hello: 'world' },
      kind: 'thing',
      createdAt: Date.now(),
      failed: true,
      retries: 3,
      lastStatus: 401,
    });

    act(() => result.current.setSession({ token: 'e30.eyJzdWIiOiJ1c2VyLTIiLCJ0eXBlIjoibW9iaWxlIn0.signature', user: secondUser }));

    await vi.waitFor(async () => {
      const [item] = await listQueued();
      expect(item.failed).toBeUndefined();
    });
  });
});

describe('MobileAuthProvider session-restore backfill (phase 2b)', () => {
  beforeEach(async () => {
    await idbStorage.removeItem(MIRRORED_TOKEN_KEY);
    await idbStorage.removeItem(DRAINED_SCOPES_KEY);
  });

  it('mirrors an existing (pre-mirror) token into IndexedDB on mount, for Background Sync', async () => {
    // Simulates a 30-day session that predates the token mirror — logging in
    // again isn't required for Background Sync to start working for it.
    window.localStorage.setItem(TOKEN_KEY, 'existing-token');
    window.localStorage.setItem(
      'fleetops_mobile_user',
      JSON.stringify({ id: 'u1', email: 'a@example.com', fullName: 'A User', role: 'CCE' }),
    );

    await mount();

    await vi.waitFor(async () => {
      expect(await idbStorage.getItem(MIRRORED_TOKEN_KEY)).toBe('existing-token');
    });
  });

  it('does not mirror anything when there is no stored token', async () => {
    await mount();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await idbStorage.getItem(MIRRORED_TOKEN_KEY)).toBeNull();
  });

  it("sweeps worker-drained client-id scopes on mount: clears each drained scope's id and removes the list", async () => {
    window.localStorage.setItem(
      'fleetops_client_id:user-1:breakdown:job-9',
      JSON.stringify({ id: 'drained-by-worker', ts: Date.now() }),
    );
    window.localStorage.setItem(
      'fleetops_client_id:detailing:job-2',
      JSON.stringify({ id: 'untouched', ts: Date.now() }),
    );
    await idbStorage.setItem(DRAINED_SCOPES_KEY, JSON.stringify([{ ownerId: 'user-1', scope: 'breakdown:job-9' }]));

    await mount();

    await vi.waitFor(() => {
      expect(window.localStorage.getItem('fleetops_client_id:user-1:breakdown:job-9')).toBeNull();
    });
    expect(window.localStorage.getItem('fleetops_client_id:detailing:job-2')).toBeTruthy();
    await vi.waitFor(async () => {
      expect(await idbStorage.getItem(DRAINED_SCOPES_KEY)).toBeNull();
    });
  });

  it('does nothing (and does not throw) when there is no drained-scopes list', async () => {
    await mount();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await idbStorage.getItem(DRAINED_SCOPES_KEY)).toBeNull();
  });

  it('tolerates a malformed drained-scopes list without throwing', async () => {
    await idbStorage.setItem(DRAINED_SCOPES_KEY, 'not json');
    const { result } = await mount();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current.loading).toBe(false);
  });
});

describe('MobileAuthProvider — customer agreement pages', () => {
  const store = new Set<string>();
  beforeEach(() => {
    store.clear();
    store.add('agreement-pages-v1');
    (globalThis as { caches?: unknown }).caches = { delete: async (name: string) => store.delete(name) };
  });
  afterEach(() => {
    delete (globalThis as { caches?: unknown }).caches;
  });

  it('logout deletes the saved agreement pages', async () => {
    const { result } = await mount();
    await flushIdb();
    store.add('agreement-pages-v1'); // saved during the session (mount's no-session wipe is a separate path)
    act(() => result.current.logout());
    await flushIdb();
    expect(store.has('agreement-pages-v1')).toBe(false);
  });

  it('a new session deletes them too', async () => {
    const { result } = await mount();
    await flushIdb();
    store.add('agreement-pages-v1');
    act(() => result.current.setSession({ token: 'e30.eyJzdWIiOiJ1c2VyLTIiLCJ0eXBlIjoibW9iaWxlIn0.signature', user: secondUser }));
    await flushIdb();
    expect(store.has('agreement-pages-v1')).toBe(false);
  });

  it('mounting with no session deletes them', async () => {
    await mount();
    await flushIdb();
    expect(store.has('agreement-pages-v1')).toBe(false);
  });
});
