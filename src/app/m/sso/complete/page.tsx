'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { setMobileToken } from '@/lib/mobile/client';
import { MOBILE_HOME, mobileSsoStartUrl, safeMobileNext } from '@/lib/mobile/ssoStart';
import type { MobileUser } from '@/lib/mobile/types';
import SsoStatus from '../_components/SsoStatus';
import { useSlowAfter } from '../_components/useSlowAfter';

/**
 * Landing target for the SSO redirect callback. Reads `token` + `u` (base64url
 * user) from the URL fragment, applies the session, and routes into the app.
 * On failure it offers to restart Microsoft sign-in towards the same return
 * destination, or the password fallback.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function SsoCompletePage() {
  const { setSession } = useMobileAuth();
  const router = useRouter();
  const [error, setError] = useState('');
  const nextRef = useRef(MOBILE_HOME);
  const slow = useSlowAfter(0, !error);

  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, '');
    const params = new URLSearchParams(hash);
    const token = params.get('token');
    const u = params.get('u');
    const next = params.get('next') || '/m/assignments';
    nextRef.current = safeMobileNext(next);

    if (!token || !u) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError('Sign-in did not complete. Please try again.');
      return;
    }

    try {
      const user = JSON.parse(atob(u.replace(/-/g, '+').replace(/_/g, '/'))) as MobileUser;
      setMobileToken(token);
      setSession({ token, user });
      // Clear the fragment so the token isn't left in the address bar / history.
      window.history.replaceState(null, '', '/m/sso/complete');
      // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- token arrives in the URL fragment, which only the client can read; session is applied to localStorage before redirecting, so a server redirect is impossible
      router.replace(next.startsWith('/m') ? next : '/m/assignments');
    } catch {
      setError('Could not read sign-in result. Please try again.');
    }
  }, [setSession, router]);

  const restartSso = () => window.location.assign(mobileSsoStartUrl(nextRef.current));

  return (
    <SsoStatus
      phase={error ? 'error' : slow ? 'slow' : 'working'}
      error={error}
      onRetry={restartSso}
      retryLabel="Sign in with Microsoft again"
    />
  );
}
