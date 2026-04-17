'use client';

import { useRouter, usePathname } from 'next/navigation';
import { useState } from 'react';
import MobileNav from './MobileNav';
import type { Role } from '@/types/auth';

interface HeaderProps {
  user: {
    full_name: string;
    email: string;
    role: string;
  };
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
}

const ROUTE_TITLES: Record<string, string> = {
  '/command-center': 'Command Center',
  '/fleet': 'Fleet',
  '/customers': 'Customers',
  '/bookings': 'Bookings',
  '/inspections': 'Inspections',
  '/traffic': 'Traffic',
  '/workshop': 'Workshop',
  '/wash-jobs': 'Wash Jobs',
  '/recoveries': 'Recoveries',
  '/ai': 'AI Insights',
  '/replacements': 'Replacement Pool',
  '/quotations': 'Quotations',
  '/incentives': 'Incentives',
  '/analytics': 'Analytics',
  '/settings': 'Settings',
};

export default function Header({ user, sidebarCollapsed, onToggleSidebar }: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const title = Object.entries(ROUTE_TITLES)
    .sort(([a], [b]) => b.length - a.length)
    .find(([path]) => pathname.startsWith(path))?.[1] ?? 'FleetOps';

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
      <header className="flex h-16 items-center justify-between border-b border-neutral-100 bg-white px-4 sm:px-6">
        <div className="flex items-center gap-3">
          {/* Mobile nav toggle */}
          <button
            onClick={() => setNavOpen(true)}
            className="md:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg text-charcoal hover:bg-neutral-100"
            aria-label="Open navigation"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          {/* Desktop sidebar toggle */}
          {onToggleSidebar && (
            <button
              onClick={onToggleSidebar}
              className="hidden md:inline-flex h-9 w-9 items-center justify-center rounded-lg text-charcoal hover:bg-neutral-100 transition-colors"
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              <svg className={`h-4 w-4 transition-transform ${sidebarCollapsed ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
              </svg>
            </button>
          )}
          <h2 className="text-base font-semibold text-charcoal">{title}</h2>
        </div>

        <div className="relative">
          <button
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Account menu"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="flex min-h-[40px] items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-neutral-50"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-charcoal text-[11px] font-bold text-white">
              {initials}
            </div>
            <div className="hidden sm:block text-left">
              <p className="text-[13px] font-semibold text-charcoal">{user.full_name}</p>
              <p className="text-[11px] text-neutral-400">{roleLabel}</p>
            </div>
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} aria-hidden />
              <div
                role="menu"
                aria-label="Account"
                onKeyDown={(e) => { if (e.key === 'Escape') setMenuOpen(false); }}
                className="absolute right-0 top-full z-50 mt-1 w-48 rounded-xl border border-neutral-100 bg-white py-1 shadow-lg"
              >
                <div className="border-b border-neutral-50 px-4 py-2">
                  <p className="text-xs text-neutral-400 truncate">{user.email}</p>
                </div>
                <button
                  role="menuitem"
                  onClick={handleLogout}
                  className="flex w-full min-h-[40px] items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
                  </svg>
                  Sign Out
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <MobileNav userRole={user.role as Role} isOpen={navOpen} onClose={() => setNavOpen(false)} />
    </>
  );
}
