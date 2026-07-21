'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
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

// Groups that render a clickable header and can be collapsed. 'core' has no header.
const COLLAPSIBLE_GROUPS: NavGroup[] = ['operations', 'finance', 'admin'];

const STORAGE_KEY = 'fleetops:nav-collapsed-groups';

function readCollapsedGroups(): Set<NavGroup> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as NavGroup[];
    return new Set(parsed);
  } catch {
    return new Set();
  }
}

export function NavList({ userRoles, onItemClick, variant = 'sidebar', collapsed = false }: NavListProps) {
  const pathname = usePathname();
  const items = useVisibleNav(userRoles);

  const grouped = useMemo(
    () =>
      items.reduce<Partial<Record<NavGroup, NavItem[]>>>((acc, item) => {
        const group = item.group ?? 'core';
        acc[group] = acc[group] || [];
        acc[group]!.push(item);
        return acc;
      }, {}),
    [items],
  );

  const isItemActive = useCallback(
    (item: NavItem) =>
      item.href === '/command-center'
        ? pathname === '/' || pathname.startsWith('/command-center')
        : pathname.startsWith(item.href),
    [pathname],
  );

  const [collapsedGroups, setCollapsedGroups] = useState<Set<NavGroup>>(() => new Set());

  // Hydrate persisted state after mount (avoids SSR mismatch).
  // react-doctor-disable-next-line react-doctor/rendering-hydration-no-flicker -- nav collapse state from localStorage must flip post-hydration to avoid an SSR mismatch; server has no access to the persisted set
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot hydrate of persisted state after mount; pre-existing pattern, flagged after react-hooks plugin bump
    setCollapsedGroups(readCollapsedGroups()); // react-doctor-disable-line react-doctor/no-initialize-state -- nav collapse state from localStorage must flip post-hydration to avoid an SSR mismatch; server has no access to the persisted set
  }, []);

  // Group holding the active route is force-expanded so the current page is reachable.
  const activeGroup = useMemo<NavGroup | null>(() => {
    for (const group of GROUP_ORDER) {
      if (grouped[group]?.some(isItemActive)) return group;
    }
    return null;
  }, [grouped, isItemActive]);

  const toggleGroup = useCallback((group: NavGroup) => {
    const next = new Set(collapsedGroups);
    if (next.has(group)) next.delete(group);
    else next.add(group);
    // Persist outside the state updater — React may replay the updater.
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
    } catch {
      // ignore persistence failures
    }
    setCollapsedGroups(next);
  }, [collapsedGroups]);

  return (
    <>
      {GROUP_ORDER.map((group) => {
        const groupItems = grouped[group];
        if (!groupItems?.length) return null;

        const isCollapsibleGroup = !collapsed && COLLAPSIBLE_GROUPS.includes(group);
        const isGroupCollapsed =
          isCollapsibleGroup && collapsedGroups.has(group) && group !== activeGroup;

        return (
          <div key={group} className="mb-1">
            {!collapsed && group !== 'core' && (
              isCollapsibleGroup ? (
                <button
                  type="button"
                  onClick={() => toggleGroup(group)}
                  aria-expanded={!isGroupCollapsed}
                  className="group/header flex w-full items-center justify-between rounded-lg px-3 pt-3 pb-1 text-left transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
                >
                  <span className="text-xs font-bold uppercase tracking-section text-neutral-400 group-hover/header:text-neutral-600">
                    {GROUP_LABELS[group]}
                  </span>
                  <svg
                    className={cn(
                      'h-3.5 w-3.5 shrink-0 text-neutral-400 transition-transform duration-200',
                      isGroupCollapsed ? '-rotate-90' : 'rotate-0',
                    )}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                    aria-hidden="true"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
              ) : (
                <div className="px-3 pt-3 pb-1">
                  <span className="text-xs font-bold text-neutral-400 uppercase tracking-section">
                    {GROUP_LABELS[group]}
                  </span>
                </div>
              )
            )}
            <div
              className={cn(
                'space-y-0.5 overflow-hidden transition-all duration-200 ease-out',
                isGroupCollapsed ? 'max-h-0 opacity-0' : 'max-h-[1000px] opacity-100',
              )}
            >
              {groupItems.map((item) => {
                const isActive = isItemActive(item);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onItemClick}
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={collapsed ? item.label : undefined}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'group relative flex items-center overflow-hidden rounded-xl border border-transparent text-sm font-medium transition-all duration-200 ease-out',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2',
                      // Touch-friendly height: 44px on mobile drawer, 40px on desktop sidebar
                      variant === 'sheet' ? 'min-h-[44px] py-2.5' : 'min-h-[40px]',
                      collapsed ? 'justify-center px-2 py-2' : 'gap-3 px-3 py-2',
                      isActive
                        ? 'border-[var(--color-primary)]/30 bg-[linear-gradient(135deg,var(--color-primary-100)_0%,var(--color-primary-50)_78%)] text-charcoal shadow-[0_8px_20px_rgba(245,166,35,0.14)]'
                        : 'text-neutral-600 hover:border-[var(--color-primary)]/25 hover:bg-[linear-gradient(135deg,rgba(245,166,35,0.16)_0%,rgba(250,247,244,0.88)_82%)] hover:text-charcoal hover:shadow-[0_6px_16px_rgba(245,166,35,0.10)]',
                    )}
                  >
                    {isActive && !collapsed && (
                      <span className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--color-primary)] shadow-[0_0_14px_rgba(245,166,35,0.45)]" />
                    )}
                    <svg
                      className={cn(
                        'h-5 w-5 shrink-0 transition-colors',
                        isActive ? 'text-[var(--color-primary-accessible)]' : 'text-neutral-500 group-hover:text-[var(--color-primary-accessible)]',
                      )}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.5}
                      aria-hidden="true"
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
