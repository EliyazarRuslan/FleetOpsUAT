'use client';

import { useEffect, useState, type ReactNode } from 'react';
import AssistantPanel from '@/components/assistant/AssistantPanel';
import { AssistantProvider } from '@/components/assistant/AssistantProvider';
import { useAssistant } from '@/components/assistant/useAssistant';
import { useIsDesktop } from '@/components/assistant/useIsDesktop';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import type { Role } from '@/types/auth';
import AccessGuard from './AccessGuard';
import Sidebar from './Sidebar';
import TopBar from './topbar/TopBar';
import type { TopBarUser } from './topbar/types';

export interface DashboardShellUser extends TopBarUser {
  id: number;
  full_name: string;
  role: Role;
  roles?: Role[];
}

interface DashboardShellProps {
  user: DashboardShellUser;
  children: ReactNode;
}

function ShellFrame({ user, children }: DashboardShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { open } = useAssistant();
  const isDesktop = useIsDesktop();
  const docked = open && isDesktop;

  // External DOM sync: body-level portals (toasts) cannot see the shell's
  // data attribute, so mirror the docked state onto <body> while docked.
  useEffect(() => {
    if (!docked) return;
    document.body.dataset.assistant = 'docked';
    return () => { delete document.body.dataset.assistant; };
  }, [docked]);
  const roles = user.roles ?? [user.role];

  return (
    <div
      // `data-assistant` lets fixed bottom-right UI (SaveBar) step clear of the docked panel.
      data-assistant={docked ? 'docked' : undefined}
      className="dashboard-theme group/shell flex h-[100dvh] overflow-hidden csp-static-eca7d7a5e460"
    >
      <Sidebar userRoles={roles} collapsed={sidebarCollapsed} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar user={user} sidebarCollapsed={sidebarCollapsed} onToggleSidebar={() => setSidebarCollapsed((c) => !c)} />
        {/* Main and the docked assistant share one row: main shrinks while the panel is open at lg+. */}
        <div className="flex min-h-0 flex-1">
          {/* relative: a hidden (sr-only, absolute) file input inside a page must belong to this scroller;
              without it the input sits on the window, and clicking "Add" scrolls the whole app off screen. */}
          <main className="dashboard-main relative min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6 csp-static-ea8b74a9ced0">
            <AccessGuard userRoles={roles}>{children}</AccessGuard>
          </main>
          {/* Keyed by user: a different user gets fresh conversation state. */}
          <AssistantPanel key={user.id} userName={user.full_name} userId={user.id} />
        </div>
      </div>
    </div>
  );
}

/** Authenticated dashboard chrome: sidebar, top bar, main and the docked assistant. */
export default function DashboardShell({ user, children }: DashboardShellProps) {
  return (
    <OverlayProvider>
      <AssistantProvider>
        <ShellFrame user={user}>{children}</ShellFrame>
      </AssistantProvider>
    </OverlayProvider>
  );
}
