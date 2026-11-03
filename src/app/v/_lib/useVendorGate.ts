'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useVendorSession, type VendorSession } from './useVendorSession';

/** Session for a signed-in-only screen: anonymous → sign in, pending change → password. */
export function useVendorGate(): VendorSession {
  const session = useVendorSession();
  const router = useRouter();
  useEffect(() => {
    // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- the vendor session is resolved client-side from /api/vendor/auth/me; pages stay static and never query the DB during render
    if (session.status === 'anonymous') router.replace('/v/login');
    // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- same: client-resolved vendor session
    else if (session.status === 'must-change') router.replace('/v/password');
  }, [session.status, router]);
  return session;
}
