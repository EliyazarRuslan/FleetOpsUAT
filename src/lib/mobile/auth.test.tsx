// @vitest-environment jsdom

/**
 * Regression test for Module G (offline phase 1): a shared phone must never
 * leak one mobile user's cached jobs into the next login. Covers both wipe
 * paths in `auth.tsx` — `logout()` and `setSession()` (a new session landing
 * on top of a stale one, e.g. SSO redirect or a second user logging in).
 */

import 'fake-indexeddb/auto';
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { idbStorage } from '@/lib/offline/idbStorage';
import { QUERY_CACHE_KEY } from '@/lib/offline/queryPersistence';
import { enqueue, listQueued } from '@/lib/offline/queue';
import { MobileAuthProvider } from './auth';
import { useMobileAuth, type MobileAuthState } from './auth-context';
import type { MobileUser } from './types';

const TOKEN_KEY = 'fleetops_mobile_token';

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

function Probe({ onReady }: { onReady: (auth: MobileAuthState) => void }) {
  onReady(useMobileAuth());
  return null;
}

/** Mounts the provider behind a real QueryClientProvider (the same context
 * `useQueryClient()` in auth.tsx reads from) with one persisted query already
 * cached in memory and a stale IndexedDB entry standing in for a previous
 * user's session. */
async function mount() {
  const queryClient = new QueryClient();
  queryClient.setQueryData(['mobile-assignments'], [{ id: 'job-1' }]);
  await idbStorage.setItem(QUERY_CACHE_KEY, '{"previousUser":true}');

  let auth: MobileAuthState | null = null;
  render(
    <QueryClientProvider client={queryClient}>
      <MobileAuthProvider>
        <Probe
          onReady={(a) => {
            auth = a;
          }}
        />
      </MobileAuthProvider>
    </QueryClientProvider>,
  );
  if (!auth) throw new Error('auth context not mounted');
  return { queryClient, auth: auth as MobileAuthState };
}

/** `clearPersistedQueries()` is invoked as `void clearPersistedQueries()` in
 * auth.tsx (fire-and-forget) — give the IndexedDB delete a tick to land. */
async function flushIdb() {
  await new Promise((resolve) => setTimeout(resolve, 20));
}

describe('MobileAuthProvider cache hygiene', () => {
  it('logout wipes the in-memory query cache and the persisted IndexedDB entry', async () => {
    const { queryClient, auth } = await mount();
    // Seed a stable client id as if a form was mid-fill when the user logged
    // out — a shared phone must not leak it to the next login.
    window.localStorage.setItem('fleetops_client_id:breakdown:job-1', JSON.stringify({ id: 'x', ts: Date.now() }));

    act(() => auth.logout());
    await flushIdb();

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(await idbStorage.getItem(QUERY_CACHE_KEY)).toBeNull();
    expect(window.localStorage.getItem('fleetops_client_id:breakdown:job-1')).toBeNull();
  });

  it("a new session wipes the previous user's cache before storing the new identity", async () => {
    const { queryClient, auth } = await mount();

    act(() => auth.setSession({ token: 't2', user: secondUser }));
    await flushIdb();

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(await idbStorage.getItem(QUERY_CACHE_KEY)).toBeNull();
    expect(window.localStorage.getItem(TOKEN_KEY)).toBe('t2');
  });

  it('logout keeps the client id for a scope whose write is still queued, but clears the rest', async () => {
    const { auth } = await mount();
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

    act(() => auth.logout());

    await vi.waitFor(() => {
      expect(window.localStorage.getItem('fleetops_client_id:detailing:job-2')).toBeNull();
    });
    // Spared because its write is still in the queue.
    expect(window.localStorage.getItem('fleetops_client_id:breakdown:job-1')).toBeTruthy();
  });

  it('a new session gives auth-rejected offline items (401/403) another chance', async () => {
    const { auth } = await mount();
    await enqueue({
      id: 'stale-report',
      url: '/api/mobile/things/stale-report',
      method: 'POST',
      body: { hello: 'world' },
      kind: 'thing',
      createdAt: Date.now(),
      failed: true,
      retries: 3,
      lastStatus: 401,
    });

    act(() => auth.setSession({ token: 't2', user: secondUser }));

    await vi.waitFor(async () => {
      const [item] = await listQueued();
      expect(item.failed).toBeUndefined();
    });
  });
});
