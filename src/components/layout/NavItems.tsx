'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import type { Role } from '@/types/auth';
import { GROUP_LABELS, type NavGroup, type NavItem } from './nav-config';
import { useVisibleNav } from './useVisibleNav';

interface NavListProps {
  userRoles: Role[];
  onItemClick?: () => void;
  variant?: 'sidebar' | 'sheet';
  collapsed?: boolean;
}

const GROUP_ORDER: NavGroup[] = ['core', 'operations', 'finance', 'admin'];

export function NavList({ userRoles, onItemClick, variant = 'sidebar', collapsed = false }: NavListProps) {
  const pathname = usePathname();
  const items = useVisibleNav(userRoles);

  const grouped = items.reduce<Record<string, NavItem[]>>((acc, item) => {
    const group = item.group ?? 'core';
    acc[group] = acc[group] || [];
    acc[group].push(item);
    return acc;
  }, {});

  return (
    <>
      {GROUP_ORDER.map((group) => {
        const groupItems = grouped[group];
        if (!groupItems?.length) return null;
        return (
          <div key={group} className="mb-1">
            {!collapsed && group !== 'core' && (
              <div className="px-3 pt-3 pb-1">
                <span className="text-xs font-bold text-neutral-400 uppercase tracking-section">
                  {GROUP_LABELS[group]}
                </span>
              </div>
            )}
            <div className="space-y-0.5">
              {groupItems.map((item) => {
                const isActive =
                  item.href === '/command-center'
                    ? pathname === '/' || pathname.startsWith('/command-center')
                    : pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onItemClick}
                    aria-current={isActive ? 'page' : undefined}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'group relative flex items-center rounded-lg text-sm font-medium transition-colors',
                      // Touch-friendly height: 44px on mobile drawer, 40px on desktop sidebar
                      variant === 'sheet' ? 'min-h-[44px] py-2.5' : 'min-h-[40px]',
                      collapsed ? 'justify-center px-2 py-2' : 'gap-3 px-3 py-2',
                      isActive
                        ? 'bg-neutral-100 text-charcoal'
                        : 'text-neutral-600 hover:bg-neutral-50 hover:text-charcoal',
                    )}
                  >
                    {isActive && !collapsed && (
                      <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary rounded-r-full" />
                    )}
                    <svg
                      className={cn(
                        'h-5 w-5 shrink-0 transition-colors',
                        isActive ? 'text-primary' : 'text-neutral-500 group-hover:text-charcoal',
                      )}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.5}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
                    </svg>
                    {!collapsed && <span className={isActive ? 'font-semibold' : ''}>{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </>
  );
}
