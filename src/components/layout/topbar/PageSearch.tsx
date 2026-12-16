'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useOverlay } from '@/components/providers/useOverlay';
import { hasUnsavedChanges, UNSAVED_CHANGES_MESSAGE } from '@/hooks/useUnsavedGuard';
import { SEARCH_MIN_CHARS, isSafeInternalHref, normalizeSearchQuery } from '@/lib/search/constants';
import type { Role } from '@/types/auth';
import { useVisibleNav } from '../useVisibleNav';
import { useRecordSearch } from './useRecordSearch';
import { buildOptionGroups, liveMessage, optionId, recordsAreCurrent, type SearchOption } from './search-options';
import { SearchResultsList } from './SearchResultsList';
import { IconButton } from './IconButton';

/**
 * ⌘K / Ctrl+K search over the pages this user can see (instant, client-side)
 * and, from two characters, their records — vehicles, jobs and customers —
 * from the permission-filtered GET /api/search. One combobox, grouped results.
 * Below `sm` the field collapses to a search icon; opening it (tap or ⌘K)
 * spreads the field across the top bar until it loses focus.
 */
/** Phones: the open field spreads across the top bar; closed, only the icon shows. */
const shellClass = (expanded: boolean) =>
  cn('relative min-w-0 sm:min-w-60 sm:max-w-md sm:flex-1', expanded && 'max-sm:absolute max-sm:inset-x-3 max-sm:top-3 max-sm:z-30');
const fieldClass = (expanded: boolean) =>
  cn('flex h-10 items-center gap-2 rounded-md border border-[var(--color-primary-100)] bg-surface-raised px-3 text-sm focus-within:border-[var(--color-primary)]', !expanded && 'max-sm:hidden');

/** The phone-only search icon; hidden while the field is open. */
function SearchIconTrigger({ hidden, onOpen }: { hidden: boolean; onOpen: () => void }) {
  if (hidden) return null;
  return (
    <IconButton label="Open search" onClick={onOpen} className="sm:hidden">
      <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
      </svg>
    </IconButton>
  );
}

export function PageSearch({ userRoles }: { userRoles: Role[] }) {
  const items = useVisibleNav(userRoles);
  const router = useRouter();
  const { activeOverlay, setActiveOverlay } = useOverlay();
  const [query, setQuery] = useState('');
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const rec = useRecordSearch(query);

  const groups = useMemo(() => buildOptionGroups(items, rec, query), [items, rec, query]);
  const flat = useMemo(
    () => groups.flatMap((g) => g.options.map((option, i) => ({ option, id: optionId(listId, g.key, i) }))),
    [groups, listId],
  );
  // Key-based: a key that vanished after a merge falls back to the first option.
  const activeIndex = Math.max(0, flat.findIndex((f) => f.option.key === activeKey));
  const active = flat[activeIndex];

  const normalized = normalizeSearchQuery(query);
  const searching = activeOverlay === 'search' && query.trim().length > 0;
  const showList = searching && flat.length > 0;
  const pending = normalized.length >= SEARCH_MIN_CHARS && !(recordsAreCurrent(rec, query) && rec.status !== 'loading');
  const statusText = (() => {
    if (!searching) return null;
    if (pending && !groups.some((g) => g.key !== 'pages')) return 'Searching vehicles, jobs, customers…';
    if (flat.length > 0) return null;
    return normalized.length < SEARCH_MIN_CHARS ? 'No matching pages' : `No pages or records match “${normalized}”`;
  })();
  const boxClass = 'absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-md border border-warm-border bg-surface-overlay py-1 shadow-[var(--shadow-raised)]';

  // One polite live region, updated only when a query's results settle.
  const settledMessage = liveMessage(groups, rec, query);
  const [live, setLive] = useState('');
  if (settledMessage !== null && settledMessage !== live) setLive(settledMessage);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.shiftKey || event.altKey) return;
      if ((event.metaKey || event.ctrlKey) && event.key?.toLowerCase() === 'k') {
        event.preventDefault();
        // Claim the overlay first so an open popover's focus trap restores
        // focus before we move it to the input on the next frame.
        setActiveOverlay('search');
        requestAnimationFrame(() => inputRef.current?.focus());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setActiveOverlay]);

  function reset() {
    // Clearing the query also aborts any in-flight record search.
    setQuery('');
    setActiveKey(null);
    setActiveOverlay(null);
  }

  function onBlur() {
    setActiveKey(null);
    if (activeOverlay === 'search') setActiveOverlay(null);
  }

  function go(href: string) {
    if (!isSafeInternalHref(href)) {
      console.error('[record-search] refused unsafe href');
      return;
    }
    // router.push bypasses useUnsavedGuard's anchor interception — ask here,
    // with the same rule (a different page) and the same message.
    const leavesPage = new URL(href, window.location.href).pathname !== window.location.pathname;
    if (leavesPage && hasUnsavedChanges() && !window.confirm(UNSAVED_CHANGES_MESSAGE)) return;
    reset();
    inputRef.current?.blur();
    router.push(href);
  }

  function select(option: SearchOption) {
    if (option.kind === 'page') go(option.href);
    else if (option.kind === 'record') go(option.hit.href);
    else rec.retry();
  }

  function moveTo(index: number) {
    const n = flat.length;
    setActiveKey(flat[((index % n) + n) % n].option.key);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const nav = showList && flat.length > 0;
    if (event.key === 'ArrowDown' && nav) {
      event.preventDefault();
      moveTo(activeIndex + 1);
    } else if (event.key === 'ArrowUp' && nav) {
      event.preventDefault();
      moveTo(activeIndex - 1);
    } else if (event.key === 'Home' && nav) {
      event.preventDefault();
      moveTo(0);
    } else if (event.key === 'End' && nav) {
      event.preventDefault();
      moveTo(flat.length - 1);
    } else if (event.key === 'Enter' && nav && active) {
      event.preventDefault();
      select(active.option);
    } else if (event.key === 'Escape') {
      reset();
    }
  }

  const expanded = activeOverlay === 'search';
  function openFromIcon() {
    setActiveOverlay('search');
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  return (
    <div className={shellClass(expanded)}>
      <SearchIconTrigger hidden={expanded} onOpen={openFromIcon} />
      <label className={fieldClass(expanded)}>
        <svg className="size-4 shrink-0 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
        </svg>
        <input
          ref={inputRef}
          role="combobox"
          aria-label="Search pages and records"
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-activedescendant={showList && active ? active.id : undefined}
          aria-autocomplete="list"
          value={query}
          placeholder="Search pages, plates, jobs, customers…"
          onFocus={() => setActiveOverlay('search')}
          onChange={(event) => { setQuery(event.target.value); setActiveKey(null); }}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
          className="min-w-0 flex-1 bg-transparent text-ink placeholder:text-neutral-500 focus:outline-none focus-visible:outline-none"
        />
        <kbd className="hidden rounded-sm border border-warm-border px-1.5 text-3xs text-neutral-500 sm:inline">⌘K</kbd>
      </label>

      {(showList || statusText) && (
        <div className={boxClass}>
          {showList && (
            <SearchResultsList
              listId={listId}
              groups={groups}
              activeKey={active?.option.key ?? null}
              busy={rec.status === 'loading'}
              onSelect={select}
              onHover={setActiveKey}
            />
          )}
          {statusText && <div className="px-3 py-2 text-sm text-neutral-500">{statusText}</div>}
        </div>
      )}
      <div role="status" aria-live="polite" className="sr-only">{live}</div>
    </div>
  );
}
