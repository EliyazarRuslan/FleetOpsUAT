'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import QueryProvider from '@/components/providers/QueryProvider';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { useCachedTheme } from '@/components/providers/useCachedTheme';
import type { ThemePref } from '@/lib/theme/theme';
import Spinner from '@/components/ui/spinner';
import type { Role } from '@/types/auth';
import GuideShell from './GuideShell';
import { GuideAccessProvider } from './useGuideAccess';

interface GuideUser {
  id: number;
  full_name: string;
  roles: Role[];
  theme?: ThemePref | null;
}

/** Client-side auth gate for the guide: same /api/auth/me probe as the dashboard layout. */
export default function GuideRoot({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<GuideUser | null>(null);
  const router = useRouter();
  // Paint the cached dark mode while /me loads; ThemeProvider takes over after.
  useCachedTheme({ modeOnly: true });

  // react-doctor-disable-next-line react-doctor/no-fetch-in-effect -- auth gate runs before QueryProvider mounts; cannot use useQuery here
  // react-doctor-disable-next-line react-doctor/nextjs-no-client-fetch-for-server-data -- session cookie + must-change-password redirect requires client-side runtime, not a server component
  useEffect(() => { // react-doctor-disable-line react-doctor/no-fetch-in-effect react-doctor/nextjs-no-client-fetch-for-server-data
    let cancelled = false;
    // react-doctor-disable-next-line react-doctor/no-promise-then-side-effect-in-effect-without-catch -- chain ends in .catch(() => router.push('/login')) which handles the rejection
    fetch('/api/auth/me')
      .then((res) => {
        if (!res.ok) throw new Error('Not authenticated');
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        if (!data.success) {
          // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- auth gate redirect derived from fetched session state; server redirect() unavailable in client useEffect
          router.push('/login');
          return;
        }
        if (data.data.must_change_password) {
          // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- auth gate redirect derived from fetched session state; server redirect() unavailable in client useEffect
          router.push('/change-password');
          return;
        }
        const roles: Role[] = data.data.roles?.length ? data.data.roles : [data.data.role];
        setUser({ id: data.data.id, full_name: data.data.full_name ?? '', roles, theme: data.data.theme });
      })
      // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- auth gate / session-expiry redirect from client-side session state
      .catch(() => { if (!cancelled) router.push('/login'); });
    return () => { cancelled = true; };
  }, [router]);

  if (!user) {
    return (
      <div className="ug-loading" role="status" aria-label="Loading the guide">
        <Spinner size="sm" className="size-5" />
      </div>
    );
  }

  return (
    <QueryProvider>
      <ThemeProvider key={user.id} userId={user.id} initial={user.theme ?? null} modeOnly>
        <GuideAccessProvider user={user}>
          <GuideShell>{children}</GuideShell>
        </GuideAccessProvider>
      </ThemeProvider>
    </QueryProvider>
  );
}
