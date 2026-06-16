import { createContext, useContext } from 'react';

/** Time granularity for dashboard aggregations. */
export type DashboardPeriod = 'day' | 'week' | 'month';

/** The filter state shared by every dashboard tab. All fields are optional
 *  except `period`, which always has a concrete value (defaults to 'month'). */
export interface DashboardFilterState {
  from?: string;
  to?: string;
  period: DashboardPeriod;
  branch?: string;
}

/** Context value: the current filter state plus immutable setters. Setters
 *  produce a new state and persist it to the URL search params, so the active
 *  filters are shareable and survive reloads. */
export interface DashboardFilterContextValue {
  filters: DashboardFilterState;
  setFrom: (from: string | undefined) => void;
  setTo: (to: string | undefined) => void;
  setPeriod: (period: DashboardPeriod) => void;
  setBranch: (branch: string | undefined) => void;
}

export const DEFAULT_PERIOD: DashboardPeriod = 'month';

export const DashboardFilterContext = createContext<DashboardFilterContextValue | null>(null);

/** Read the dashboard filters. Throws if used outside <DashboardFilters>, which
 *  keeps misuse loud instead of silently handing back stale defaults. */
export function useDashboardFilters(): DashboardFilterContextValue {
  const ctx = useContext(DashboardFilterContext);
  if (!ctx) {
    throw new Error('useDashboardFilters must be used within a DashboardFilters provider');
  }
  return ctx;
}
