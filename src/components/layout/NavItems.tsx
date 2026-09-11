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
  const [search, setSearch] = useState('');
  const query = collapsed ? '' : search.trim().toLowerCase();

  const grouped = useMemo(
    () =>
      items.filter(item => item.label.toLowerCase().includes(query)).reduce<Partial<Record<NavGroup, NavItem[]>>>((acc, item) => {
        const group = item.group ?? 'core';
        acc[group] = acc[group] || [];
        acc[group]!.push(item);
        return acc;
      }, {}),
    [items, query],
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
      {!collapsed && (
        <div className="mb-3 space-y-1 px-1">
          <input type="search" aria-label="Find a page" placeholder="Find a page…" value={search}
            onChange={event => setSearch(event.target.value)}
            className="nav-search min-h-11 w-full border px-3 text-sm" />
          {search && <button type="button" onClick={() => setSearch('')} className="shell-control interactive min-h-11 px-2 text-xs" aria-label="Clear page search">Clear search</button>}
          {query && !Object.keys(grouped).length && <p role="status" className="shell-muted px-2 py-2 text-xs">No matching pages</p>}
        </div>
      )}
      {GROUP_ORDER.map((group) => {
        const groupItems = grouped[group];
        if (!groupItems?.length) return null;

        const isCollapsibleGroup = !collapsed && COLLAPSIBLE_GROUPS.includes(group);
        // Active group can still collapse — the current page stays open; the
        // header chevron is how you hide Quotations / Incentives / etc.
        const isGroupCollapsed = !query && isCollapsibleGroup && collapsedGroups.has(group);

        return (
          <div key={group} className="mb-1">
            {!collapsed && group !== 'core' && (
              isCollapsibleGroup ? (
                <button
                  type="button"
                  onClick={() => toggleGroup(group)}
                  aria-expanded={!isGroupCollapsed}
                  className="shell-control group/header flex min-h-11 w-full items-center justify-between px-3 pt-3 pb-1 text-left transition-colors"
                >
                  <span className="text-xs font-bold uppercase tracking-section">
                    {GROUP_LABELS[group]}
                  </span>
                  <svg
                    className={cn(
                      'h-3.5 w-3.5 shrink-0 transition-transform duration-200',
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
              hidden={isGroupCollapsed}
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
                      'nav-link group relative flex items-center overflow-hidden border border-transparent text-sm font-medium transition-colors duration-200 ease-out',
                      // Touch-friendly height: 44px on mobile drawer, 40px on desktop sidebar
                      variant === 'sheet' ? 'min-h-[44px] py-2.5' : 'min-h-[40px]',
                      collapsed ? 'justify-center px-2 py-2' : 'gap-3 px-3 py-2',
                    )}
                  >
                    {isActive && (
                      <span aria-hidden className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--color-primary)]" />
                    )}
                    <svg
                      className={cn(
                        'h-5 w-5 shrink-0 transition-colors',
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
