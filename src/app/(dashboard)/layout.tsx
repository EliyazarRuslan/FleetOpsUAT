'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Sidebar from '@/components/layout/Sidebar';
import TopBar from '@/components/layout/topbar/TopBar';
import AccessGuard from '@/components/layout/AccessGuard';
import QueryProvider from '@/components/providers/QueryProvider';
import SocketListener from '@/components/providers/SocketListener';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { useCachedThemeMode } from '@/components/providers/useCachedThemeMode';
import { DEFAULT_THEME, type ThemePref } from '@/lib/theme/theme';
import ChatBubble from '@/components/chat/ChatBubble';
import ToastContainer from '@/components/ui/Toast';
import Spinner from '@/components/ui/spinner';
import type { Role } from '@/types/auth';

interface UserData {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  roles?: Role[];
  branch_id: number | null;
  must_change_password: boolean;
  theme?: ThemePref;
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<UserData | null>(null);
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- loading IS read in render: `if (loading || !user) return <LoadingScreen />`
  const [loading, setLoading] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const router = useRouter();
  // Paint a cached dark mode before /me resolves; ThemeProvider takes over once mounted.
  useCachedThemeMode();

  // react-doctor-disable-next-line react-doctor/no-fetch-in-effect -- auth gate runs before QueryProvider mounts; cannot use useQuery here
  // react-doctor-disable-next-line react-doctor/nextjs-no-client-fetch-for-server-data -- session cookie + must-change-password redirect requires client-side runtime, not a server component
  // The dashboard is a fixed-viewport shell — all scrolling happens inside
  // <main>, never the document. Lock body scroll while mounted so stray
  // body-level portals (Radix aria announcers, toasts) can't stretch the
  // page and create a phantom document scrollbar. Restored on unmount so
  // login / mobile-web / public routes keep normal document scroll.
  useEffect(() => {
    // Lock BOTH html and body — body overflow propagates to the viewport via
    // <html>, so hiding body alone still lets a tall body-level portal scroll
    // the document. Restored on unmount for login / mobile / public routes.
    const html = document.documentElement;
    const prevHtml = html.style.overflow;
    const prevBody = document.body.style.overflow;
    html.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => { html.style.overflow = prevHtml; document.body.style.overflow = prevBody; };
  }, []);

  // Client-side auth gate: the session cookie is read client-side and drives a
  // router.push redirect, which a server component can't do — so the
  // /api/auth/me probe must run in this effect.
  useEffect(() => { // react-doctor-disable-line react-doctor/no-fetch-in-effect react-doctor/nextjs-no-client-fetch-for-server-data
    // react-doctor-disable-next-line react-doctor/no-promise-then-side-effect-in-effect-without-catch -- chain ends in .catch(() => router.push('/login')) which handles the rejection; .finally always resets loading
    fetch('/api/auth/me')
      .then((res) => {
        if (!res.ok) throw new Error('Not authenticated');
        return res.json();
      })
      .then((data) => {
        if (data.success) {
          if (data.data.must_change_password) {
            // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- auth gate redirect derived from fetched session state; server redirect() unavailable in client useEffect
            router.push('/change-password');
            return;
          }
          setUser(data.data);
        } else {
          // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- auth gate redirect derived from fetched session state; server redirect() unavailable in client useEffect
          router.push('/login');
        }
      })
      // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- auth gate redirect derived from fetched session state; server redirect() unavailable in client useEffect
      .catch(() => router.push('/login'))
      .finally(() => setLoading(false));
  }, [router]);

  // Session watchdog: the cookie expires after 8h, but long-lived tabs keep
  // showing cached query data — writes then fail with "Not authenticated"
  // out of nowhere. Re-probe every 5 min (and on tab refocus) and bounce to
  // login the moment the session is gone.
  useEffect(() => { // react-doctor-disable-line react-doctor/no-fetch-in-effect react-doctor/nextjs-no-client-fetch-for-server-data
    let redirected = false;
    const check = async () => {
      try {
        const res = await fetch('/api/auth/me');
        if (res.status === 401 && !redirected) {
          redirected = true;
          // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- session-expiry redirect from polled auth state; server redirect() unavailable in client useEffect
          router.push('/login');
        }
      } catch {
        // Network blips are not logouts — only a definitive 401 redirects.
      }
    };
    const interval = setInterval(check, 5 * 60_000);
    const onFocus = () => { void check(); };
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(interval); window.removeEventListener('focus', onFocus); };
  }, [router]);

  if (loading || !user) {
    return (
      <div className="flex h-[100dvh] items-center justify-center bg-surface">
        <div className="flex flex-col items-center gap-4">
          <div className="flex size-12 items-center justify-center rounded-xl bg-charcoal">
            <svg
              className="size-6 text-primary"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6"
              />
            </svg>
          </div>
          <div className="flex flex-col items-center gap-2">
            <Spinner size="sm" className="size-5" />
            <p className="text-xs font-medium uppercase tracking-widest text-neutral-400">
              Loading
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <QueryProvider>
      <ThemeProvider initial={user.theme ?? DEFAULT_THEME}>
      <OverlayProvider>
        <SocketListener />
        <div
          className="dashboard-theme flex h-[100dvh] overflow-hidden csp-static-eca7d7a5e460"

        >
          <Sidebar userRoles={user.roles ?? [user.role]} collapsed={sidebarCollapsed} />
          <div className="flex flex-1 flex-col overflow-hidden">
            <TopBar user={user} sidebarCollapsed={sidebarCollapsed} onToggleSidebar={() => setSidebarCollapsed((c) => !c)} />
            <main
              className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6 csp-static-ea8b74a9ced0"

            >
              <AccessGuard userRoles={user.roles ?? [user.role]}>{children}</AccessGuard>
            </main>
          </div>
        </div>
        <ChatBubble />
        <ToastContainer />
      </OverlayProvider>
      </ThemeProvider>
    </QueryProvider>
  );
}
