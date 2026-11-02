'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useOverlay } from '@/components/providers/useOverlay';
import type { Role } from '@/types/auth';
import { useVisibleNav } from '../useVisibleNav';
import { filterPages } from './page-search';

/**
 * ⌘K / Ctrl+K page jump over the pages this user can see. Sub-project 4
 * extends the same box to records (vehicles, jobs, customers).
 */
export function PageSearch({ userRoles }: { userRoles: Role[] }) {
  const items = useVisibleNav(userRoles);
  const router = useRouter();
  const { activeOverlay, setActiveOverlay } = useOverlay();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const results = useMemo(() => filterPages(items, query), [items, query]);
  const searching = activeOverlay === 'search' && query.trim().length > 0;
  const showList = searching && results.length > 0;
  const showEmpty = searching && results.length === 0;
  const boxClass = 'absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-md border border-warm-border bg-surface-raised py-1 shadow-[var(--shadow-raised)]';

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
    setQuery('');
    setActiveIndex(0);
    setActiveOverlay(null);
  }

  function onBlur() {
    setActiveIndex(0);
    if (activeOverlay === 'search') setActiveOverlay(null);
  }

  function go(href: string) {
    reset();
    inputRef.current?.blur();
    router.push(href);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' && results.length) {
      event.preventDefault();
      setActiveIndex((i) => (i + 1) % results.length);
    } else if (event.key === 'ArrowUp' && results.length) {
      event.preventDefault();
      setActiveIndex((i) => (i - 1 + results.length) % results.length);
    } else if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault();
      go(results[activeIndex].href);
    } else if (event.key === 'Escape') {
      reset();
    }
  }

  return (
    <div className="relative min-w-0 flex-1 sm:max-w-md">
      <label className="flex h-10 items-center gap-2 rounded-md border border-[var(--color-primary-100)] bg-surface-raised px-3 text-sm focus-within:border-[var(--color-primary)]">
        <svg className="size-4 shrink-0 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
        </svg>
        <input
          ref={inputRef}
          role="combobox"
          aria-label="Search pages"
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-activedescendant={showList && results[activeIndex] ? `${listId}-${activeIndex}` : undefined}
          aria-autocomplete="list"
          value={query}
          placeholder="Search pages…"
          onFocus={() => setActiveOverlay('search')}
          onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
          className="min-w-0 flex-1 bg-transparent text-charcoal placeholder:text-neutral-500 focus:outline-none"
        />
        <kbd className="hidden rounded-sm border border-warm-border px-1.5 text-3xs text-neutral-500 sm:inline">⌘K</kbd>
      </label>

      {showList && (
        <ul id={listId} role="listbox" aria-label="Pages" className={boxClass}>
          {results.map((item, index) => (
            <li
              key={item.href}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              onMouseDown={(event) => { event.preventDefault(); go(item.href); }}
              onMouseEnter={() => setActiveIndex(index)}
              className="cursor-pointer px-3 py-2 text-sm text-charcoal aria-selected:bg-[var(--color-primary-50)] aria-selected:text-[var(--color-primary-accessible)]"
            >
              {item.label}
            </li>
          ))}
        </ul>
      )}
      {showEmpty && (
        <div role="status" className={`${boxClass} px-3 py-2 text-sm text-neutral-500`}>No matching pages</div>
      )}
    </div>
  );
}
