'use client';

import { useId, useRef, useState } from 'react';
import { usePopoverDismiss } from '@/hooks/usePopoverDismiss';
import type { NavItem } from './nav-config';
import { groupNavItems, visibleGroups } from './navSearch';
import NavItemLink from './NavItemLink';

interface CollapsedNavSearchProps {
  items: readonly NavItem[];
  isActive: (item: NavItem) => boolean;
  onItemClick?: () => void;
}

const SEARCH_ICON = 'M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z';

/**
 * Collapsed-rail page finder: a search icon that opens a flyout with the same
 * "Find a page" search the expanded sidebar has, listing matching pages.
 */
export default function CollapsedNavSearch({ items, isActive, onItemClick }: CollapsedNavSearchProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const close = () => { setOpen(false); setSearch(''); };
  usePopoverDismiss(open, { onClose: close, triggerRef, panelRef });

  const grouped = groupNavItems(items, search);
  const hits = visibleGroups(grouped).flatMap((group) => grouped[group] ?? []);
  const pick = () => { close(); onItemClick?.(); };

  return (
    <div className="mb-3">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-label="Find a page"
        title="Find a page"
        aria-expanded={open}
        aria-haspopup="true"
        className="shell-control interactive dashboard-touch flex min-h-[40px] w-full items-center justify-center px-2 py-2"
      >
        <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d={SEARCH_ICON} />
        </svg>
      </button>
      {open && (
        <>
          <button type="button" tabIndex={-1} aria-hidden className="fixed inset-0 z-40 cursor-default" onClick={close} />
          <section
            ref={panelRef}
            aria-labelledby={titleId}
            className="dashboard-shell fixed left-16 top-16 z-50 ml-2 w-64 space-y-2 rounded-[var(--radius-md)] border p-3 shadow-lg"
          >
            <span id={titleId} className="sr-only">Find a page</span>
            <input type="search" aria-label="Find a page" placeholder="Find a page…" value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="nav-search min-h-11 w-full border px-3 text-sm" />
            {hits.length === 0 && <p role="status" className="shell-muted px-2 py-2 text-xs">No matching pages</p>}
            <div className="max-h-[60vh] space-y-0.5 overflow-y-auto">
              {hits.map((item) => (
                <NavItemLink key={item.href} item={item} active={isActive(item)} onClick={pick} />
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
