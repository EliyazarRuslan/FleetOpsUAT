import { useMemo } from 'react';

/* ------------------------------------------------------------------ *
 * Types
 * ------------------------------------------------------------------ */

export interface PersonSummary {
  name: string;
  userId?: number | string | null;
  total: number;
  count: number;
}

export interface TypeSummary {
  jobType: string;
  total: number;
  count: number;
}

export interface SummaryTotals {
  total: number;
  count: number;
  pending: number;
  approved: number;
  paid: number;
}

export interface IncentiveSummary {
  byPerson: PersonSummary[];
  byType: TypeSummary[];
  totals: SummaryTotals;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

export function humanizeJobType(jobType: string): string {
  if (!jobType) return '—';
  if (/[a-z]/.test(jobType)) return jobType;
  return jobType
    .split(/[_\s]+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '—';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Query error takes precedence; otherwise a `success:false` envelope. */
export function resolveErrorMsg(
  isError: boolean,
  error: unknown,
  data: ApiResponse<IncentiveSummary> | undefined,
): string | null {
  if (isError) return error instanceof Error ? error.message : 'Failed to load summary';
  if (data && !data.success) return data.error ?? 'Failed to load summary';
  return null;
}

/** Sorted leaderboard/type lists plus the scale maxima the bars use. */
export function useSummaryDerived(summary: IncentiveSummary | undefined) {
  const byPerson = useMemo(
    () => [...(summary?.byPerson ?? [])].sort((a, b) => b.total - a.total),
    [summary],
  );
  const byType = useMemo(
    () => [...(summary?.byType ?? [])].sort((a, b) => b.total - a.total),
    [summary],
  );
  const totals = summary?.totals;
  const topPersonTotal = byPerson[0]?.total ?? 0;
  const typeMax = byType[0]?.total ?? 0;
  const hasData =
    !!summary && (byPerson.length > 0 || byType.length > 0 || (totals?.count ?? 0) > 0);

  return { byPerson, byType, totals, topPersonTotal, typeMax, hasData };
}
