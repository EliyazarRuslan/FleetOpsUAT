'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { setMobileToken } from '@/lib/mobile/client';
import { MOBILE_HOME } from '@/lib/mobile/ssoStart';
import type { LoginResponse } from '@/lib/mobile/types';
import SsoStatus from '../_components/SsoStatus';
import { useSlowAfter } from '../_components/useSlowAfter';

/** Read the cookie→JWT exchange result. Throws on any failure. */
async function readBridgeResponse(res: Response): Promise<LoginResponse> {
  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    throw new Error(errBody?.error || 'Bridge failed');
  }
  const json = await res.json().catch(() => null);
  if (!json?.success) {
    throw new Error(json?.error || 'Bridge failed');
  }
  return json.data as LoginResponse;
}

/**
 * Landing target after the web SSO callback. Reads the freshly-set web cookie
 * via /api/mobile/auth/from-web, exchanges it for a mobile JWT, applies the
 * session, and routes into the app. Says what it is doing, and offers a
 * retry (same exchange) plus the password fallback when it stalls or fails.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function SsoBridgePage() {
  const { setSession } = useMobileAuth();
  const router = useRouter();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const slow = useSlowAfter(attempt, !error);

  // react-doctor-disable-next-line react-doctor/nextjs-no-client-fetch-for-server-data -- the bridge must run client-side: it exchanges the web session cookie for a mobile JWT that is written to localStorage, which a server component cannot do
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/mobile/auth/from-web', {
          credentials: 'same-origin',
        });
        const session = await readBridgeResponse(res);
        if (cancelled) return;
        setMobileToken(session.token);
        setSession(session);
        // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- redirect happens only after the client-side cookie→JWT exchange lands in localStorage; cannot be a server redirect
        router.replace(MOBILE_HOME);
      } catch {
        if (!cancelled) setError('Microsoft sign-in could not complete. Try again.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setSession, router]);

  // Retry runs the same exchange from the button press (not by re-running the effect).
  const retry = async () => {
    setError('');
    setAttempt((n) => n + 1);
    try {
      const res = await fetch('/api/mobile/auth/from-web', { credentials: 'same-origin' });
      const session = await readBridgeResponse(res);
      setMobileToken(session.token);
      setSession(session);
      router.replace(MOBILE_HOME);
    } catch {
      setError('Microsoft sign-in could not complete. Try again.');
    }
  };

  return <SsoStatus phase={error ? 'error' : slow ? 'slow' : 'working'} error={error} onRetry={() => void retry()} />;
}
