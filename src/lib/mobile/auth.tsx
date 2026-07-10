'use client';

/**
 * Mobile-web auth context.
 *
 * Holds the logged-in mobile user + JWT, persists the token to localStorage,
 * and exposes login / SSO / logout. Mirrors the native Android app's session
 * model (30-day bearer token, `/api/mobile/auth/*`).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  clearMobileToken,
  getMobileToken,
  MobileApiError,
  mobileApi,
  setMobileToken,
} from './client';
import type { LoginResponse, MobileUser } from './types';

interface MobileAuthState {
  user: MobileUser | null;
  /** True until the initial token-restore check completes. */
  loading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  /** Exchange an Azure AD id_token for a mobile session (Microsoft SSO). */
  loginWithSso: (idToken: string) => Promise<void>;
  /** Apply a session minted elsewhere (e.g. the SSO redirect callback). */
  setSession: (session: LoginResponse) => void;
  logout: () => void;
}

const MobileAuthContext = createContext<MobileAuthState | null>(null);

const USER_KEY = 'fleetops_mobile_user';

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

  // Restore session from localStorage on mount.
  useEffect(() => {
    const token = getMobileToken();
    const stored = readStoredUser();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot session restore from localStorage on mount; pre-existing pattern, flagged after react-hooks plugin bump
    if (token && stored) setUser(stored); // react-doctor-disable-line react-doctor/no-initialize-state -- auth loading two-pass: session restored from localStorage after mount, so `user` intentionally flips post-hydration to stay SSR-safe
    setLoading(false); // react-doctor-disable-line react-doctor/no-initialize-state -- auth loading two-pass: `loading` flips false only after the mount-time token restore completes; SSR renders the loading state

  }, []);

  const applySession = useCallback((session: LoginResponse) => {
    setMobileToken(session.token);
    persistUser(session.user);
    setUser(session.user);
  }, []);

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
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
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
    try {
      window.localStorage.removeItem(USER_KEY);
    } catch {
      // ignore
    }
    setUser(null);
  }, []);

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

export function useMobileAuth(): MobileAuthState {
  const ctx = useContext(MobileAuthContext);
  if (!ctx) {
    throw new Error('useMobileAuth must be used within MobileAuthProvider');
  }
  return ctx;
}
