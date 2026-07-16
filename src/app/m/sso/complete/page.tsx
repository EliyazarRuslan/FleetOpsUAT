'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { setMobileToken } from '@/lib/mobile/client';
import type { MobileUser } from '@/lib/mobile/types';
import Spinner from '@/components/ui/spinner';

/**
 * Landing target for the SSO redirect callback. Reads `token` + `u` (base64url
 * user) from the URL fragment, applies the session, and routes into the app.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function SsoCompletePage() {
  const { setSession } = useMobileAuth();
  const router = useRouter();
  const [error, setError] = useState('');

  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, '');
    const params = new URLSearchParams(hash);
    const token = params.get('token');
    const u = params.get('u');
    const next = params.get('next') || '/m/assignments';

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
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError('Could not read sign-in result. Please try again.');
    }
  }, [setSession, router]);

  if (error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-sm font-medium text-red-600">{error}</p>
        <button
          type="button"
          onClick={() => router.replace('/m/login')}
          className="text-sm font-semibold text-[var(--color-primary-dark)] underline"
        >
          Back to sign in
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-center justify-center py-20">
      <Spinner size="lg" />
    </div>
  );
}
