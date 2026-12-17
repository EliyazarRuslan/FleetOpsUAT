'use client';

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import type { Role } from '@/types/auth';
import { GROUP_LABELS, type NavGroup, type NavItem } from './nav-config';
import { useVisibleNav } from './useVisibleNav';
import { groupNavItems, visibleGroups } from './navSearch';
import NavItemLink from './NavItemLink';
import CollapsedNavSearch from './CollapsedNavSearch';

interface NavListProps {
  userRoles: Role[];
  onItemClick?: () => void;
  variant?: 'sidebar' | 'sheet';
  collapsed?: boolean;
}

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

function GroupHeader({ group, collapsed, onToggle }: { group: NavGroup; collapsed: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      className="shell-control group/header flex min-h-11 w-full sm:min-h-9 items-center justify-between px-3 pt-3 pb-1 text-left transition-colors"
    >
      <span className="text-xs font-medium leading-4">{GROUP_LABELS[group]}</span>
      <svg
        className={cn('h-3.5 w-3.5 shrink-0 transition-transform duration-200', collapsed ? '-rotate-90' : 'rotate-0')}
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden="true"
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
      </svg>
    </button>
  );
}

function PageSearch({ search, setSearch, noMatches }: { search: string; setSearch: (v: string) => void; noMatches: boolean }) {
  return (
    <div className="mb-3 space-y-1 px-1">
      <input type="search" aria-label="Find a page" placeholder="Find a page…" value={search}
        onChange={event => setSearch(event.target.value)}
        className="nav-search min-h-11 w-full border px-3 text-sm" />
      {search && <button type="button" onClick={() => setSearch('')} className="shell-control interactive min-h-11 min-w-11 px-2 text-xs" aria-label="Clear page search">Clear search</button>}
      {noMatches && <p role="status" className="shell-muted px-2 py-2 text-xs">No matching pages</p>}
    </div>
  );
}

export function NavList({ userRoles, onItemClick, variant = 'sidebar', collapsed = false }: NavListProps) {
  const pathname = usePathname();
  const items = useVisibleNav(userRoles);
  const [search, setSearch] = useState('');
  // A previous search or manual collapse must not hide the next destination.
  // Reset only transient state, leaving saved group preferences untouched.
  const [lastPath, setLastPath] = useState(pathname);
  const [activeClosed, setActiveClosed] = useState(false);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setSearch('');
    setActiveClosed(false);
  }
  const query = collapsed ? '' : search.trim().toLowerCase();
  const grouped = groupNavItems(items, query);
  const groups = visibleGroups(grouped);

  const isItemActive = useCallback(
    (item: NavItem) => pathname === item.href || pathname.startsWith(`${item.href}/`)
      || (pathname === '/' && item.href === '/command-center'),
    [pathname],
  );

  const activeGroup = items.find(isItemActive)?.group;
  const activeGroupRef = useRef<HTMLDivElement>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<NavGroup> | null>(null);

  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate browser preferences after SSR, before measuring the active row
    setCollapsedGroups(readCollapsedGroups());
  }, []);

  const hydrated = collapsedGroups !== null;
  useLayoutEffect(() => {
    if (!hydrated) return;
    activeGroupRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [pathname, activeGroup, hydrated]);

  const toggleGroup = (group: NavGroup, wasCollapsed: boolean) => {
    const next = new Set(collapsedGroups);
    if (wasCollapsed) next.delete(group);
    else next.add(group);
    if (group === activeGroup) setActiveClosed(!wasCollapsed);
    // Persist outside the state updater — React may replay the updater.
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
    } catch {
      // ignore persistence failures
    }
    setCollapsedGroups(next);
  };

  return (
    <>
      {collapsed
        ? <CollapsedNavSearch items={items} isActive={isItemActive} onItemClick={onItemClick} />
        : <PageSearch search={search} setSearch={setSearch} noMatches={Boolean(query) && groups.length === 0} />}
      {groups.map((group, index) => {
        // Every group has a header and can collapse; search always reveals matches.
        // The icon-only rail drops the headers but keeps a divider between groups.
        const isGroupCollapsed = !query && !collapsed && (group === activeGroup
          ? activeClosed
          : Boolean(collapsedGroups?.has(group)));
        return (
          <div key={group} className="mb-1">
            {collapsed
              ? index > 0 && <hr className="shell-divider mx-2 my-2 border-t" />
              : <GroupHeader group={group} collapsed={isGroupCollapsed} onToggle={() => toggleGroup(group, isGroupCollapsed)} />}
            <div
              ref={group === activeGroup ? activeGroupRef : undefined}
              hidden={isGroupCollapsed}
              className={cn(
                'space-y-0.5 overflow-hidden transition-all duration-200 ease-out',
                isGroupCollapsed ? 'max-h-0 opacity-0' : 'max-h-[1000px] opacity-100',
              )}
            >
              {(grouped[group] ?? []).map((item) => (
                <NavItemLink
                  key={item.href}
                  item={item}
                  active={isItemActive(item)}
                  iconOnly={collapsed}
                  touch={variant === 'sheet'}
                  onClick={onItemClick}
                />
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}
