'use client';

import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cn } from '@/lib/utils';
import { fetchSuggestions } from '../_lib/api';
import { useDebouncedValue } from '../_lib/useDebouncedValue';

const MIN_QUERY = 2;

interface PlateSearchInputProps {
  /** Fired with the chosen plate — a suggestion, or whatever was typed on Enter. */
  onSelect: (vehicleNumber: string) => void;
  /** `hero` is the landing search; `compact` sits in the results header. */
  variant?: 'hero' | 'compact';
  autoFocus?: boolean;
  placeholder?: string;
}

/**
 * Plate combobox — debounced suggestions from /api/vehicle-history/suggest,
 * navigable with the arrow keys, Enter to choose, Escape to dismiss.
 */
export default function PlateSearchInput({
  onSelect,
  variant = 'hero',
  autoFocus = false,
  placeholder = 'Search a vehicle number…',
}: PlateSearchInputProps) {
  const inputId = useId();
  const listId = `${inputId}-suggestions`;

  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const query = useDebouncedValue(text.trim(), 220);
  const longEnough = query.length >= MIN_QUERY;

  const { data: suggestions = [], isFetching, isError } = useQuery({
    queryKey: ['vh-suggest', query],
    queryFn: () => fetchSuggestions(query),
    enabled: longEnough,
    staleTime: 60_000,
  });

  const listVisible = open && longEnough && suggestions.length > 0;
  const hero = variant === 'hero';

  function choose(vehicleNumber: string) {
    setText('');
    setOpen(false);
    setActiveIndex(-1);
    onSelect(vehicleNumber);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (listVisible && event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % suggestions.length);
      return;
    }
    if (listVisible && event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const picked = listVisible && activeIndex >= 0 ? suggestions[activeIndex].vehicleNumber : text.trim().toUpperCase();
      if (picked) choose(picked);
    }
  }

  return (
    <div className="relative">
      <label htmlFor={inputId} className="label-th mb-2 block">
        Vehicle number
      </label>

      <div className="flex items-start gap-2">
      <div className="relative min-w-0 flex-1">
      <svg
        aria-hidden
        className={cn(
          'pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400',
          hero ? 'size-5' : 'size-4',
        )}
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
      </svg>

      <input
        id={inputId}
        value={text}
        // The landing hero is a search-first page — the field is the only thing on it.
        autoFocus={autoFocus}
        onChange={(event) => {
          setText(event.target.value.toUpperCase());
          setOpen(true);
          setActiveIndex(-1);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={listVisible}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        className={cn(
          'w-full rounded-lg border border-[var(--color-warm-border)] bg-surface-raised font-semibold tracking-label text-ink placeholder:font-normal placeholder:tracking-normal placeholder:text-neutral-400',
          'transition-shadow focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] focus:ring-offset-2',
          hero ? 'h-11 pl-12 pr-4 text-sm' : 'h-11 pl-10 pr-3 text-sm',
        )}
      />
      </div>
      <button type="button" onClick={() => { const plate = text.trim().toUpperCase(); if (plate) choose(plate); }} disabled={!text.trim()} className="interactive h-11 shrink-0 rounded-lg bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-on-primary)] disabled:opacity-50">Search</button>
      </div>

      {listVisible && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Matching vehicles"
          className="absolute inset-x-0 top-full z-30 mt-2 max-h-72 overflow-y-auto rounded-xl border border-[var(--color-warm-border)] bg-surface-raised py-1 shadow-lg"
        >
          {suggestions.map((suggestion, index) => (
            <li key={suggestion.vehicleNumber}>
              <button
                type="button"
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(suggestion.vehicleNumber)}
                className={cn(
                  'interactive flex w-full items-baseline gap-3 px-4 py-2.5 text-left',
                  index === activeIndex && 'bg-[var(--color-primary-50)]',
                )}
              >
                <span className="text-tabular text-sm font-bold text-ink">{suggestion.vehicleNumber}</span>
                {suggestion.model && <span className="min-w-0 truncate text-xs text-neutral-500">{suggestion.model}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && longEnough && !isFetching && suggestions.length === 0 && (
        <p className="absolute inset-x-0 top-full z-30 mt-2 rounded-xl border border-[var(--color-warm-border)] bg-surface-raised px-4 py-3 text-xs text-neutral-500">
          {isError ? 'Suggestions are unavailable. You can still search an exact vehicle number.' : `No fleet vehicle matches “${query}”. Press Search to look up its history anyway.`}
        </p>
      )}
    </div>
  );
}
