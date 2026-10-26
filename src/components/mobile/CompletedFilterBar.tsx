'use client';

import { cn } from '@/lib/utils';
import {
  hasActiveFilter,
  type CompletedFilter,
  EMPTY_COMPLETED_FILTER,
} from '@/lib/mobile/completedFilter';

interface CompletedFilterBarProps {
  filter: CompletedFilter;
  onChange: (next: CompletedFilter) => void;
  /** Visible cards / total, shown as "n of m" once a filter is active. */
  shown: number;
  total: number;
}

/**
 * Search + calendar filters for the mobile Completed tab. Native date/month
 * inputs give the OS calendar picker — no picker library, works one-handed.
 * Day and month are mutually exclusive: picking one clears the other.
 */
export default function CompletedFilterBar({ filter, onChange, shown, total }: CompletedFilterBarProps) {
  const active = hasActiveFilter(filter);
  const fieldCls =
    'h-11 w-full rounded-md border border-[var(--color-warm-border)] bg-white px-3 text-sm text-charcoal ' +
    'placeholder:text-neutral-400 focus:border-charcoal focus:outline-none';

  return (
    <div className="flex flex-col gap-2 px-4 pt-3">
      {/* Search */}
      <div className="relative">
        <svg
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0z" />
        </svg>
        <input
          type="search"
          inputMode="search"
          value={filter.q}
          onChange={(e) => onChange({ ...filter, q: e.target.value })}
          placeholder="Search vehicle, job no, company…"
          aria-label="Search completed jobs"
          className={cn(fieldCls, 'pl-9')}
        />
      </div>

      {/* Calendar filter — native day picker (month input dropped: its empty
          "---- --" placeholder read as a broken duplicate of this field). */}
      <div className="flex items-center gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Filter by day</span>
          <input
            type="date"
            value={filter.day}
            onChange={(e) => onChange({ ...filter, day: e.target.value, month: '' })}
            aria-label="Filter by day"
            className={cn(fieldCls, filter.day ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)]' : 'text-neutral-500')}
          />
        </label>
        {active && (
          <button
            type="button"
            onClick={() => onChange(EMPTY_COMPLETED_FILTER)}
            className="interactive h-11 shrink-0 rounded-md border border-[var(--color-warm-border)] bg-white px-3 text-xs font-semibold text-neutral-600 hover:border-charcoal hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
          >
            Clear
          </button>
        )}
      </div>

      {active && (
        <p className="text-xs text-neutral-500" role="status">
          {shown} of {total} completed job{total === 1 ? '' : 's'}
        </p>
      )}
    </div>
  );
}
