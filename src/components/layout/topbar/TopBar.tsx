'use client';

import { usePathname } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useOverlay } from '@/components/providers/useOverlay';
import type { Role } from '@/types/auth';
import MobileNav from '../MobileNav';
import { NAV_ITEMS } from '../nav-config';
import { AccountMenu } from './AccountMenu';
import { IconButton } from './IconButton';
import { LiveStatusPill } from './LiveStatusPill';
import { PageSearch } from './PageSearch';
import { ThemePicker } from './ThemePicker';
import type { TopBarUser } from './types';

const SORTED_NAV = NAV_ITEMS.toSorted((a, b) => b.href.length - a.href.length);

interface TopBarProps {
  user: TopBarUser;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
}

export default function TopBar({ user, sidebarCollapsed, onToggleSidebar }: TopBarProps) {
  const pathname = usePathname();
  const { activeOverlay, setActiveOverlay } = useOverlay();
  const [navOpen, setNavOpen] = useState(false);
  const roles = user.roles ?? [user.role as Role];
  const chatOpen = activeOverlay === 'chat';
  const title = useMemo(
    () => SORTED_NAV.find((item) => pathname.startsWith(item.href))?.label ?? 'FleetOps',
    [pathname],
  );

  return (
    <>
      <header className="dashboard-header relative flex h-16 shrink-0 items-center gap-3 border-b px-4 shadow-[inset_0_2px_0_var(--color-primary)] sm:px-6 csp-static-799a0552b1b9">
        <button
          type="button"
          onClick={() => setNavOpen(true)}
          className="shell-control inline-flex min-h-[44px] min-w-[44px] items-center justify-center lg:hidden"
          aria-label="Open navigation"
        >
          <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="shell-control hidden size-9 items-center justify-center lg:inline-flex"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <svg className={`size-4 transition-transform ${sidebarCollapsed ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
          </button>
        )}
        <p className="hidden min-w-0 shrink-0 items-center gap-2 text-sm text-neutral-500 md:flex">
          <span>FleetOps</span>
          <span aria-hidden="true">/</span>
          <span className="truncate font-medium text-charcoal">{title}</span>
        </p>

        <PageSearch userRoles={roles} />

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <LiveStatusPill />
          <IconButton
            label="Ask FleetOps Assistant"
            active={chatOpen}
            aria-expanded={chatOpen}
            className="hidden lg:inline-flex"
            onClick={() => setActiveOverlay(chatOpen ? null : 'chat')}
          >
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z" />
            </svg>
          </IconButton>
          <ThemePicker />
          <AccountMenu user={user} />
        </div>
      </header>

      <MobileNav userRoles={roles} isOpen={navOpen} onClose={() => setNavOpen(false)} />
    </>
  );
}
