'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Sidebar from '@/components/layout/Sidebar';
import Header from '@/components/layout/Header';
import QueryProvider from '@/components/providers/QueryProvider';
import SocketListener from '@/components/providers/SocketListener';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import ChatBubble from '@/components/chat/ChatBubble';
import ToastContainer from '@/components/ui/Toast';
import type { Role } from '@/types/auth';

interface UserData {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  branch_id: number | null;
  must_change_password: boolean;
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<UserData | null>(null);
  const [loading, setLoading] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const router = useRouter();

  useEffect(() => {
    fetch('/api/auth/me')
      .then((res) => {
        if (!res.ok) throw new Error('Not authenticated');
        return res.json();
      })
      .then((data) => {
        if (data.success) {
          if (data.data.must_change_password) {
            router.push('/change-password');
            return;
          }
          setUser(data.data);
        } else {
          router.push('/login');
        }
      })
      .catch(() => router.push('/login'))
      .finally(() => setLoading(false));
  }, [router]);

  if (loading || !user) {
    return (
      <div className="flex h-[100dvh] items-center justify-center bg-surface">
        <div className="flex flex-col items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-charcoal">
            <svg
              className="h-6 w-6 text-primary"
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
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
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
      <OverlayProvider>
        <SocketListener />
        <div
          className="flex h-[100dvh] overflow-hidden"
          style={{
            paddingLeft: 'env(safe-area-inset-left)',
            paddingRight: 'env(safe-area-inset-right)',
          }}
        >
          <Sidebar userRole={user.role} collapsed={sidebarCollapsed} />
          <div className="flex flex-1 flex-col overflow-hidden">
            <Header user={user} sidebarCollapsed={sidebarCollapsed} onToggleSidebar={() => setSidebarCollapsed((c) => !c)} />
            <main
              className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6"
              style={{
                paddingBottom:
                  'calc(var(--floating-bubble-gap) + env(safe-area-inset-bottom, 0px))',
              }}
            >
              {children}
            </main>
          </div>
        </div>
        <ChatBubble />
        <ToastContainer />
      </OverlayProvider>
    </QueryProvider>
  );
}
