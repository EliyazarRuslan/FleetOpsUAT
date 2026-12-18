'use client';

/**
 * Mobile-web auth context.
 *
 * Holds the logged-in mobile user + JWT, persists the token to localStorage,
 * and exposes login / SSO / logout. Mirrors the native Android app's session
 * model (30-day bearer token, `/api/mobile/auth/*`).
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MobileAuthContext, type MobileAuthState } from './auth-context';
import {
  clearMobileToken,
  getMobileToken,
  MobileApiError,
  mobileApi,
  setMobileToken,
} from './client';
import { mirrorToken } from './sessionMirror';
import { idbStorage } from '@/lib/offline/idbStorage';
import { clearPersistedQueries } from '@/lib/offline/queryPersistence';
import { clearAgreementPages } from '@/lib/offline/agreementPages';
import { clearStableClientId } from '@/lib/offline/clientId';
import { retryAuthRejected } from '@/lib/offline/queue';
import { requestImmediateFlush } from '@/lib/offline/useOfflineQueue';
import type { LoginResponse, MobileUser } from './types';

const USER_KEY = 'fleetops_mobile_user';

/**
 * Key the worker's Background Sync replay (`public/sw-replay.js`) writes to
 * after draining a queued item that carried a stable-client-id `scope` — a
 * worker cannot reach `clientId.ts`'s localStorage-backed
 * `clearStableClientId` directly, so it appends the scope here instead and
 * leaves the actual clearing to the next time the page loads (below).
 */
const DRAINED_SCOPES_KEY = 'fleetops_drained_scopes';

/**
 * Reads and clears {@link DRAINED_SCOPES_KEY}, calling `clearStableClientId`
 * for every scope the worker drained since the last time this ran. Never
 * throws — a malformed or missing list is treated as "nothing to sweep".
 */
async function sweepWorkerDrainedScopes(): Promise<void> {
  try {
    const raw = await idbStorage.getItem(DRAINED_SCOPES_KEY);
    if (!raw) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    // Old string markers have no owner; never let them clear another user's ID.
    for (const entry of Array.isArray(parsed) ? parsed : []) {
      if (entry && typeof entry.ownerId === 'string' && typeof entry.scope === 'string') {
        clearStableClientId(entry.scope, entry.ownerId);
      }
    }
    await idbStorage.removeItem(DRAINED_SCOPES_KEY);
  } catch (err) {
    console.error('[auth] failed to sweep worker-drained client-id scopes', err);
  }
}

function readStoredUser(): MobileUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as MobileUser) : null;
  } catch {
    return null;
  }
}

function persistUser(user: MobileUser): void {
  try {
    window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // ignore
  }
}

export function MobileAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<MobileUser | null>(null);
  const [loading, setLoading] = useState(true);
  // MobileAuthProvider renders inside MobileQueryProvider (see src/app/m/layout.tsx).
  const queryClient = useQueryClient();

  // Restore session from localStorage on mount.
  useEffect(() => {
    const token = getMobileToken();
    const stored = readStoredUser();
    if (token && stored) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot session restore from localStorage on mount; pre-existing pattern, flagged after react-hooks plugin bump
      setUser(stored); // react-doctor-disable-line react-doctor/no-initialize-state -- auth loading two-pass: session restored from localStorage after mount, so `user` intentionally flips post-hydration to stay SSR-safe
      void mirrorToken(token).catch((error) => console.error('[auth] failed to restore token mirror', error));
    } else {
      // Orphan token or user alone must not trip the login↔assignments gate.
      clearMobileToken();
      // No session: no customer agreement pages may stay on the phone either.
      void clearAgreementPages();
      try {
        window.localStorage.removeItem(USER_KEY);
      } catch {
        // ignore
      }
    }
    // Pick up any stable-client-id scopes the worker's Background Sync
    // replay drained directly (it cannot reach clientId.ts's localStorage
    // from a worker) — see sweepWorkerDrainedScopes's doc.
    void sweepWorkerDrainedScopes();
    setLoading(false); // react-doctor-disable-line react-doctor/no-initialize-state -- auth loading two-pass: `loading` flips false only after the mount-time token restore completes; SSR renders the loading state

  }, []);

  const applySession = useCallback(
    (session: LoginResponse) => {
      // A different user may be logging in on the same phone — drop whatever
      // the previous session cached (memory first, then IndexedDB) before
      // storing the new identity.
      queryClient.clear();
      void clearPersistedQueries();
      void clearAgreementPages();
      setMobileToken(session.token);
      persistUser(session.user);
      setUser(session.user);
      // Items set aside after exhausting their retries against an EXPIRED
      // token would otherwise stay set aside forever — give them a fresh
      // start now that a new token is in hand.
      void retryAuthRejected()
        .then((n) => {
          if (n > 0) {
            console.info(`[auth] re-queued ${n} auth-rejected offline item(s)`);
            // Send them right away rather than waiting out the ≥30 s
            // auto-flush gap — the mount-time opportunistic flush (see
            // useOfflineQueue) can race ahead of this IndexedDB round-trip
            // and find nothing to do yet.
            void requestImmediateFlush();
          }
        })
        .catch((err) => console.error('[auth] failed to re-queue auth-rejected items', err));
    },
    [queryClient],
  );

  const login = useCallback(
    async (email: string, password: string) => {
      // Authenticate against the SAME accounts as the dashboard (web `users`
      // table). This sets the fleetops_token web cookie.
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new MobileApiError(errBody?.error || 'Invalid credentials', res.status);
      }
      const json = await res.json().catch(() => null);
      if (!json?.success) {
        throw new MobileApiError(json?.error || 'Invalid credentials', res.status);
      }
      // Bridge the web session into a mobile JWT for /api/mobile/* calls.
      const session = await mobileApi.get<LoginResponse>('/api/mobile/auth/from-web');
      applySession(session);
    },
    [applySession],
  );

  const loginWithSso = useCallback(
    async (idToken: string) => {
      const session = await mobileApi.post<LoginResponse>(
        '/api/mobile/auth/sso',
        { idToken },
      );
      applySession(session);
    },
    [applySession],
  );

  const logout = useCallback(() => {
    clearMobileToken();
    // Owner-namespaced IDs and unsent queue data survive logout for the original user.
    // Intentional for voucher signature PNGs, queued signs and vehicle-condition
    // drafts too: purging them would destroy a customer's signature before it
    // synced. They are owner-scoped (queue items carry `ownerId`, mirrors use
    // `ownerScopedKey`), so another user on this device can neither list,
    // retry nor send them — see queue.ownerScope.test.ts.
    try {
      window.localStorage.removeItem(USER_KEY);
    } catch {
      // ignore
    }
    queryClient.clear();
    void clearPersistedQueries();
    void clearAgreementPages();
    setUser(null);
  }, [queryClient]);

  const value = useMemo<MobileAuthState>(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      login,
      loginWithSso,
      setSession: applySession,
      logout,
    }),
    [user, loading, login, loginWithSso, applySession, logout],
  );

  return (
    <MobileAuthContext.Provider value={value}>
      {children}
    </MobileAuthContext.Provider>
  );
}

