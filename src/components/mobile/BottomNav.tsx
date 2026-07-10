'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

interface NavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
}

const ICON_CLS = 'size-6';

/** Primary destinations rendered directly in the bottom bar (max 4 + More). */
const PRIMARY_ITEMS: NavItem[] = [
  {
    href: '/m/assignments',
    label: 'Jobs',
    icon: (
      <svg className={ICON_CLS} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2" />
      </svg>
    ),
  },
  {
    href: '/m/recoveries',
    label: 'Recovery',
    icon: (
      <svg className={ICON_CLS} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 7h8m-8 4h8m-8 4h5M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2z" />
      </svg>
    ),
  },
  {
    href: '/m/rentals',
    label: 'Rentals',
    icon: (
      <svg className={ICON_CLS} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 13l1.5-4.5A2 2 0 016.4 7h11.2a2 2 0 011.9 1.5L21 13m-18 0v4a1 1 0 001 1h1a1 1 0 001-1v-1h12v1a1 1 0 001 1h1a1 1 0 001-1v-4m-18 0h18M6.5 16h.01M17.5 16h.01" />
      </svg>
    ),
  },
  {
    href: '/m/vouchers',
    label: 'Vouchers',
    icon: (
      <svg className={ICON_CLS} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 5v2m0 4v2m0 4v2M5 5h14a2 2 0 012 2v3a2 2 0 000 4v3a2 2 0 01-2 2H5a2 2 0 01-2-2v-3a2 2 0 000-4V7a2 2 0 012-2z" />
      </svg>
    ),
  },
];

/** Secondary destinations surfaced through the "More" sheet. */
const OVERFLOW_ITEMS: NavItem[] = [
  {
    href: '/m/customer-charges',
    label: 'Charges',
    icon: (
      <svg className={ICON_CLS} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 7h6m-6 4h6m-3 8a9 9 0 110-18 9 9 0 010 18z" />
      </svg>
    ),
  },
  {
    href: '/m/lta',
    label: 'LTA',
    icon: (
      <svg className={ICON_CLS} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
      </svg>
    ),
  },
  {
    href: '/m/claims',
    label: 'Claims',
    icon: (
      <svg className={ICON_CLS} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25z" />
      </svg>
    ),
  },
];

/** The "More" trigger glyph (horizontal ellipsis). */
const MORE_ICON = (
  <svg className={ICON_CLS} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h.01M12 12h.01M19 12h.01" />
  </svg>
);

function isRouteActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function BottomNav() {
  const pathname = usePathname();
  const [sheetOpen, setSheetOpen] = useState(false);
  // Track the path the sheet was opened at so a route change auto-closes it
  // (e.g. browser back/forward) without a setState-in-effect cascade.
  const [openedAtPath, setOpenedAtPath] = useState<string | null>(null);

  const moreActive = OVERFLOW_ITEMS.some((item) => isRouteActive(pathname, item.href));

  // Derived close: if navigation moved us off the path where the sheet opened,
  // treat the sheet as closed for this render.
  const isSheetVisible = sheetOpen && openedAtPath === pathname;

  const openSheet = () => {
    setOpenedAtPath(pathname);
    setSheetOpen(true);
  };
  const closeSheet = () => setSheetOpen(false);

  // Close on Escape while the sheet is open.
  useEffect(() => {
    if (!isSheetVisible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeSheet();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSheetVisible]);

  return (
    <>
      {isSheetVisible && (
        <div className="fixed inset-0 z-40">
          {/* Backdrop — tap to dismiss. */}
          <button
            type="button"
            aria-label="Close menu"
            onClick={closeSheet}
            className="absolute inset-0 h-full w-full bg-black/30 backdrop-blur-[1px]"
          />
          {/* Slide-up sheet anchored above the bar. */}
          <div
            // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- dismissible bottom-sheet nav menu anchored above the tab bar (not aria-modal, not full-screen); native <dialog>'s top-layer promotion + showModal lifecycle conflict with the anchored positioning and the pathname-derived open state, and the repo intentionally avoids native <dialog> (see components/ui/Dialog.tsx)
            role="dialog"
            aria-label="More destinations"
            className="animate-slide-up absolute inset-x-0 bottom-0 rounded-t-2xl border-t border-[var(--color-warm-border)] bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(0,0,0,0.12)]"
          >
            <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-neutral-300" />
            <p className="px-5 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
              More
            </p>
            <ul className="pb-3">
              {OVERFLOW_ITEMS.map((item) => {
                const active = isRouteActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      onClick={closeSheet}
                      className={cn(
                        'flex min-h-[56px] items-center gap-3.5 px-5 text-sm font-medium transition-colors',
                        active
                          ? 'text-[var(--color-primary-dark)]'
                          : 'text-neutral-700 hover:bg-[var(--color-warm-surface,#faf8f5)]',
                      )}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      <nav
        aria-label="Primary"
        className="sticky bottom-0 z-30 grid grid-cols-5 border-t border-[var(--color-warm-border)] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        {PRIMARY_ITEMS.map((item) => {
          const active = isRouteActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-h-[56px] flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors',
                active
                  ? 'text-[var(--color-primary-dark)]'
                  : 'text-neutral-500 hover:text-neutral-700',
              )}
            >
              {item.icon}
              <span>{item.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => (isSheetVisible ? closeSheet() : openSheet())}
          aria-expanded={isSheetVisible}
          aria-label="More destinations"
          className={cn(
            'flex min-h-[56px] flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors',
            isSheetVisible || moreActive
              ? 'text-[var(--color-primary-dark)]'
              : 'text-neutral-500 hover:text-neutral-700',
          )}
        >
          {MORE_ICON}
          <span>More</span>
        </button>
      </nav>
    </>
  );
}
