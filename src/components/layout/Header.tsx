'use client';

import { useRouter, usePathname } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import MobileNav from './MobileNav';
import { NAV_ITEMS } from './nav-config';
import { useOverlay } from '@/components/providers/useOverlay';
import { usePopoverDismiss } from '@/hooks/usePopoverDismiss';
import type { Role } from '@/types/auth';

// Sorted once at module scope (longest href first) so title resolution is a
// scan rather than a sort+scan on every render.
const SORTED_NAV = NAV_ITEMS.toSorted((a, b) => b.href.length - a.href.length);

interface HeaderProps {
  user: {
    full_name: string;
    email: string;
    role: string;
    roles?: Role[];
  };
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
}

export default function Header({ user, sidebarCollapsed, onToggleSidebar }: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { activeOverlay, setActiveOverlay } = useOverlay();
  const [navOpen, setNavOpen] = useState(false);

  // Derived from the shared overlay coordinator: the account menu is open
  // exactly while it is the active overlay, so another overlay taking over
  // closes it automatically — no state-sync effect needed.
  const menuOpen = activeOverlay === 'account';

  const toggleMenu = () => setActiveOverlay(menuOpen ? null : 'account');
  const closeMenu = () => setActiveOverlay(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Escape closes the menu from anywhere and returns focus to the trigger.
  usePopoverDismiss(menuOpen, { onClose: closeMenu, triggerRef: menuTriggerRef, panelRef: menuRef });
  const title = useMemo(
    () => SORTED_NAV.find((item) => pathname.startsWith(item.href))?.label ?? 'FleetOps',
    [pathname],
  );

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  }

  const initials = user.full_name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const roleLabel = user.role.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());

  return (
    <>
      <header
        className="dashboard-shell relative flex h-16 shrink-0 items-center justify-between border-b px-4 sm:px-6"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <span className="absolute bottom-0 left-0 h-[2px] w-full bg-linear-to-r from-[var(--color-primary)] via-[var(--color-primary)]/30 to-transparent" aria-hidden />
        <div className="flex items-center gap-3">
          {/* Mobile/tablet nav toggle (hidden at lg+) */}
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            className="shell-control inline-flex min-h-[44px] min-w-[44px] items-center justify-center lg:hidden"
            aria-label="Open navigation"
          >
            <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          {/* Desktop sidebar collapse toggle (lg+ only, matches persistent sidebar) */}
          {onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              className="shell-control hidden lg:inline-flex size-9 items-center justify-center transition-colors"
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              <svg className={`size-4 transition-transform ${sidebarCollapsed ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
              </svg>
            </button>
          )}
          <h2 className="text-base font-semibold">{title}</h2>
        </div>

        <div className="relative">
          <button
            type="button"
            ref={menuTriggerRef}
            onClick={toggleMenu}
            aria-label="Account menu"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="shell-control flex min-h-[44px] items-center gap-3 px-3 py-2 transition-colors"
          >
            <div className="flex size-8 items-center justify-center rounded-full bg-charcoal text-xs font-bold text-white ring-1 ring-[var(--color-primary)]/40">
              {initials}
            </div>
            <div className="hidden sm:block text-left">
              <p className="text-sm font-semibold text-[var(--color-surface-raised)]">{user.full_name}</p>
              <p className="shell-muted text-xs">{roleLabel}</p>
            </div>
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={closeMenu} aria-hidden />
              <div
                ref={menuRef}
                role="menu"
                tabIndex={-1}
                aria-label="Account"
                className="account-menu absolute right-0 top-full z-50 mt-1 w-48 rounded-lg border border-warm-border py-1"
              >
                <div className="border-b border-neutral-50 px-4 py-2">
                  <p className="text-xs text-neutral-600 truncate">{user.email}</p>
                </div>
                <a
                  href="/user-guide.html"
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  onClick={closeMenu}
                  className="flex w-full min-h-[40px] items-center gap-2 border-b border-neutral-50 px-4 py-2 text-sm text-charcoal hover:bg-neutral-100 transition-colors"
                >
                  <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
                  </svg>
                  User Guide
                </a>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  className="flex w-full min-h-[40px] items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors"
                >
                  <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
                  </svg>
                  Sign Out
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <MobileNav userRoles={user.roles ?? [user.role as Role]} isOpen={navOpen} onClose={() => setNavOpen(false)} />
    </>
  );
}
