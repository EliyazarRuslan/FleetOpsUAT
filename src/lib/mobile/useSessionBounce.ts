'use client';

import { useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useMobileAuth } from './auth-context';

/**
 * A feed answered 401: the session is gone, so sign out and go to login.
 * Done in an effect, not during render — logging out mid-render fights the
 * auth gate and looks like a refresh / blink loop on App Proxy (same pattern
 * as the Jobs screen).
 */
export function useSessionBounce(sessionExpired: boolean): void {
  const router = useRouter();
  const { logout } = useMobileAuth();

  const signOut = useCallback(() => {
    logout();
    router.replace('/m/login');
  }, [logout, router]);

  useEffect(() => {
    if (!sessionExpired) return;
    signOut();
  }, [sessionExpired, signOut]);
}
