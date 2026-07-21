'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { setMobileToken } from '@/lib/mobile/client';
import type { LoginResponse } from '@/lib/mobile/types';
import Spinner from '@/components/ui/spinner';

/**
 * Landing target after the web SSO callback. Reads the freshly-set web cookie
 * via /api/mobile/auth/from-web, exchanges it for a mobile JWT, applies the
 * session, and routes into the app.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function SsoBridgePage() {
  const { setSession } = useMobileAuth();
  const router = useRouter();
  const [error, setError] = useState('');

  // react-doctor-disable-next-line react-doctor/nextjs-no-client-fetch-for-server-data -- the bridge must run client-side: it exchanges the web session cookie for a mobile JWT that is written to localStorage, which a server component cannot do
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/mobile/auth/from-web', {
          credentials: 'same-origin',
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          throw new Error(errBody?.error || 'Bridge failed');
        }
        const json = await res.json().catch(() => null);
        if (!json?.success) {
          throw new Error(json?.error || 'Bridge failed');
        }
        if (cancelled) return;
        const session = json.data as LoginResponse;
        setMobileToken(session.token);
        setSession(session);
        // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- redirect happens only after the client-side cookie→JWT exchange lands in localStorage; cannot be a server redirect
        router.replace('/m/assignments');
      } catch {
        if (!cancelled) setError('Microsoft sign-in could not complete. Try again.');
      }
    })();
    return () => {
      cancelled = true;
    };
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
