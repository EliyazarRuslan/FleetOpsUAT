'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useAssistant } from '@/components/assistant/useAssistant';
import { FOCUS_RING } from '@/components/ui/controlStates';
import { accidentSasEnabledInBrowserBundle } from '@/lib/accidents/flag';
import type { Role } from '@/types/auth';
import MobileNav from '../MobileNav';
import { breadcrumbHref, breadcrumbsFor } from './breadcrumbs';
import { AccountMenu } from './AccountMenu';
import { IconButton } from './IconButton';
import { LiveStatusPill } from './LiveStatusPill';
import { PageSearch } from './PageSearch';
import { ThemePicker } from './ThemePicker';
import type { TopBarUser } from './types';

function Breadcrumbs() {
  const crumbs = breadcrumbsFor(usePathname(), { incidentsEnabled: accidentSasEnabledInBrowserBundle() });
  const current = crumbs[crumbs.length - 1];
  const ancestors = crumbs.slice(0, -1);
  const parent = ancestors.findLast(crumb => crumb.href);
  const back = current.label === 'Details' ? parent : undefined;

  return (
    <div className="min-w-0 flex-1 [container-type:inline-size] sm:basis-52">
      <nav aria-label="Breadcrumb" className="text-sm shell-muted">
        {back?.href && (
          <Link href={breadcrumbHref(back.href)} className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-md font-medium text-header-fg sm:hidden ${FOCUS_RING}`}>
            Back{' '}<span className="sr-only">to {back.label}</span>
          </Link>
        )}
        <ol className={`flex items-center gap-2 ${back?.href ? 'max-sm:hidden' : ''}`}>
          {ancestors.map(({ label, href }, index) => (
            <li key={href ?? index} className={`hidden min-w-0 items-center gap-2 ${href && href === parent?.href ? 'sm:flex' : '@[28rem]:flex'}`}>
              {href ? (
                <Link href={breadcrumbHref(href)} className={`truncate rounded-sm hover:text-header-fg hover:underline ${FOCUS_RING}`}>{label}</Link>
              ) : (
                <span className="truncate">{label}</span>
              )}
              <span aria-hidden="true">/</span>
            </li>
          ))}
          <li aria-current="page" className="truncate font-medium text-header-fg">{current.label}</li>
        </ol>
      </nav>
    </div>
  );
}

interface TopBarProps {
  user: TopBarUser;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
}

export default function TopBar({ user, sidebarCollapsed, onToggleSidebar }: TopBarProps) {
  const { open: assistantOpen, toggle: toggleAssistant, triggerRef: assistantTriggerRef } = useAssistant();
  const [navOpen, setNavOpen] = useState(false);
  const roles = user.roles ?? [user.role as Role];

  return (
    <>
      <header className="dashboard-header relative flex h-16 shrink-0 items-center gap-1 border-b px-2 sm:gap-3 sm:px-6 shadow-[inset_0_2px_0_var(--color-primary)] csp-static-799a0552b1b9">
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
            className="shell-control touch-hit hidden size-9 items-center justify-center lg:inline-flex"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <svg className={`size-4 transition-transform ${sidebarCollapsed ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
          </button>
        )}
        <Breadcrumbs />
        <PageSearch userRoles={roles} />

        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <LiveStatusPill />
          <IconButton
            ref={assistantTriggerRef}
            label="Ask FleetOps Assistant"
            active={assistantOpen}
            aria-expanded={assistantOpen}
            onClick={toggleAssistant}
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
