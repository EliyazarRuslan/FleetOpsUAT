'use client';

import { useCallback, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  DEFAULT_PERIOD,
  DashboardFilterContext,
  type DashboardFilterContextValue,
  type DashboardFilterState,
  type DashboardPeriod,
} from './FilterContext';

const PERIODS: { id: DashboardPeriod; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
];

/** Optional branches. Kept inline for now; the UI agents can swap this for a
 *  data-driven list without touching the URL/context plumbing below. */
const BRANCHES: { value: string; label: string }[] = [
  { value: '', label: 'All branches' },
  { value: 'central', label: 'Central' },
  { value: 'north', label: 'North' },
  { value: 'east', label: 'East' },
  { value: 'west', label: 'West' },
];

function isPeriod(value: string | null): value is DashboardPeriod {
  return value === 'day' || value === 'week' || value === 'month';
}

interface DashboardFiltersProps {
  /** The tabs render inside the provider so they can read the active filters. */
  children: React.ReactNode;
}

/**
 * Filter bar + provider for the dashboards route. State lives in the URL search
 * params (?from=&to=&period=&branch=) — matching the app's ?tab= idiom — so the
 * active view is shareable and survives reloads. Reads are derived from the URL
 * each render; writes go through router.replace with an immutable param copy.
 */
export default function DashboardFilters({ children }: DashboardFiltersProps) {
  // Web API method bindings (URLSearchParams.get / router.replace) require `this`;
  // destructuring would throw "Illegal invocation" at runtime.
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();

  const periodParam = searchParams.get('period');
  const filters: DashboardFilterState = useMemo(
    () => ({
      from: searchParams.get('from') ?? undefined,
      to: searchParams.get('to') ?? undefined,
      period: isPeriod(periodParam) ? periodParam : DEFAULT_PERIOD,
      branch: searchParams.get('branch') ?? undefined,
    }),
    [searchParams, periodParam],
  );

  // Update a single search param immutably, preserving any others (e.g. ?tab=).
  const setParam = useCallback(
    (key: string, value: string | undefined) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value) {
        params.set(key, value);
      } else {
        params.delete(key);
      }
      const query = params.toString();
      router.replace(query ? `?${query}` : '?', { scroll: false });
    },
    [searchParams, router],
  );

  const value: DashboardFilterContextValue = useMemo(
    () => ({
      filters,
      setFrom: (from) => setParam('from', from),
      setTo: (to) => setParam('to', to),
      setPeriod: (period) => setParam('period', period),
      setBranch: (branch) => setParam('branch', branch),
    }),
    [filters, setParam],
  );

  return (
    <DashboardFilterContext.Provider value={value}>
      <div className="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-white p-3 sm:flex-row sm:flex-wrap sm:items-end sm:gap-4">
        {/* Date range */}
        <div className="flex flex-col gap-1">
          <label htmlFor="dashboard-from" className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">
            From
          </label>
          <input
            id="dashboard-from"
            type="date"
            value={filters.from ?? ''}
            max={filters.to || undefined}
            onChange={(e) => value.setFrom(e.target.value || undefined)}
            className="rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="dashboard-to" className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">
            To
          </label>
          <input
            id="dashboard-to"
            type="date"
            value={filters.to ?? ''}
            min={filters.from || undefined}
            onChange={(e) => value.setTo(e.target.value || undefined)}
            className="rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
          />
        </div>

        {/* Period segmented control */}
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">Period</span>
          <div
            role="group"
            aria-label="Aggregation period"
            className="inline-flex rounded-lg border border-neutral-200 bg-neutral-50 p-0.5"
          >
            {PERIODS.map((p) => {
              const isActive = filters.period === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => value.setPeriod(p.id)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive ? 'bg-charcoal text-white shadow-sm' : 'text-neutral-500 hover:text-charcoal'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional branch select */}
        <div className="flex flex-col gap-1">
          <label htmlFor="dashboard-branch" className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">
            Branch
          </label>
          <div className="relative">
            <select
              id="dashboard-branch"
              value={filters.branch ?? ''}
              onChange={(e) => value.setBranch(e.target.value || undefined)}
              className="w-full appearance-none rounded-lg border border-neutral-200 bg-white px-3 py-2 pr-9 text-sm font-medium text-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
            >
              {BRANCHES.map((b) => (
                <option key={b.value || 'all'} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
            <svg
              aria-hidden
              className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
            </svg>
          </div>
        </div>
      </div>

      {children}
    </DashboardFilterContext.Provider>
  );
}
