'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';
import type { NavItem } from './nav-config';

interface NavItemLinkProps {
  item: NavItem;
  active: boolean;
  /** Icon-only rail: label moves to aria-label/title. */
  iconOnly?: boolean;
  /** Taller rows for the mobile sheet. */
  touch?: boolean;
  onClick?: () => void;
}

export default function NavItemLink({ item, active, iconOnly = false, touch = false, onClick }: NavItemLinkProps) {
  return (
    <Link
      href={item.href}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      aria-label={iconOnly ? item.label : undefined}
      title={iconOnly ? item.label : undefined}
      className={cn(
        'nav-link group relative flex items-center overflow-hidden border border-transparent text-sm font-medium transition-colors duration-200 ease-out',
        // Touch-friendly height: 44px on mobile drawer, 40px on desktop sidebar
        touch ? 'min-h-[44px] py-2.5' : 'min-h-[40px]',
        iconOnly ? 'justify-center px-2 py-2' : 'gap-3 px-3 py-2',
      )}
    >
      {active && (
        <span aria-hidden className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--color-primary)]" />
      )}
      <svg className="h-5 w-5 shrink-0 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
      </svg>
      {!iconOnly && <span className={cn('truncate whitespace-nowrap', active && 'font-semibold')}>{item.label}</span>}
    </Link>
  );
}
