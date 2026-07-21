'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import { ErrorBanner } from '@/app/(dashboard)/settings/_components/skeletons';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatCurrency } from '@/lib/utils';

/* ------------------------------------------------------------------ *
 * Types
 * ------------------------------------------------------------------ */

interface PersonSummary {
  name: string;
  userId?: number | string | null;
  total: number;
  count: number;
}

interface TypeSummary {
  jobType: string;
  total: number;
  count: number;
}

interface SummaryTotals {
  total: number;
  count: number;
  pending: number;
  approved: number;
  paid: number;
}

interface IncentiveSummary {
  byPerson: PersonSummary[];
  byType: TypeSummary[];
  totals: SummaryTotals;
}

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

function humanizeJobType(jobType: string): string {
  if (!jobType) return '—';
  if (/[a-z]/.test(jobType)) return jobType;
  return jobType
    .split(/[_\s]+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '—';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/* ------------------------------------------------------------------ *
 * Tab
 * ------------------------------------------------------------------ */

export default function IncentiveSummaryTab() {
  const [periodMonth, setPeriodMonth] = useState('');

  const { data, isLoading, isError, error, refetch } = useQuery<ApiResponse<IncentiveSummary>>({
    queryKey: ['incentive-ledger', 'summary', periodMonth],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (periodMonth) params.set('periodMonth', periodMonth);
      const res = await fetch(`/api/incentive-ledger/summary?${params.toString()}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to load summary');
      }
      return res.json();
    },
  });

  const summary = data?.data;
  const errorMsg = isError
    ? error instanceof Error
      ? error.message
      : 'Failed to load summary'
    : data && !data.success
      ? data.error ?? 'Failed to load summary'
      : null;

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

  return (
    <div className="space-y-5">
      {/* Period selector */}
      <div className="flex flex-col gap-1.5 sm:max-w-xs">
        <label htmlFor="summary-period" className="label-th">
          Period month
        </label>
        <input
          id="summary-period"
          type="month"
          value={periodMonth}
          onChange={(e) => setPeriodMonth(e.target.value)}
          className="h-9 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
        />
        <p className="text-xs text-neutral-500">
          {periodMonth ? `Showing ${periodMonth}` : 'Showing all periods'}
        </p>
      </div>

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={() => refetch()} />}

      {isLoading && !data ? (
        <SummarySkeleton />
      ) : !errorMsg && !hasData ? (
        <EmptyState
          title="No incentive data"
          description="No incentive entries match the selected period."
        />
      ) : !errorMsg && totals ? (
        <>
          {/* Totals strip */}
          <section
            aria-label="Period totals"
            className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-[var(--color-warm-border)] bg-[var(--color-warm-border)] sm:grid-cols-5"
          >
            <TotalCell
              label="Total value"
              value={formatCurrency(totals.total)}
              accent
              span
            />
            <TotalCell label="Entries" value={String(totals.count)} />
            <TotalCell label="Pending" value={String(totals.pending)} tone="warning" />
            <TotalCell label="Approved" value={String(totals.approved)} tone="info" />
            <TotalCell label="Paid" value={String(totals.paid)} tone="success" />
          </section>

          {/* Bento: leaderboard (wide) + by-type (narrow) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
            {/* Leaderboard */}
            <section className="rounded-2xl border border-neutral-200 bg-white p-5 lg:col-span-3">
              <div className="flex items-baseline justify-between">
                <h3 className="text-base font-semibold text-charcoal">Leaderboard</h3>
                <span className="label-eyebrow">By person</span>
              </div>
              {byPerson.length === 0 ? (
                <p className="mt-6 text-sm text-neutral-400">No per-person data.</p>
              ) : (
                <ol className="mt-4 space-y-2.5">
                  {byPerson.map((p, idx) => {
                    const pct = topPersonTotal > 0 ? Math.max(6, (p.total / topPersonTotal) * 100) : 0;
                    const isLeader = idx === 0;
                    return (
                      <li
                        key={`${p.userId ?? p.name}`}
                        className="relative overflow-hidden rounded-xl border border-neutral-100 bg-neutral-50/40 px-3 py-2.5"
                      >
                        <div
                          aria-hidden
                          className={`absolute inset-y-0 left-0 ${isLeader ? 'bg-[var(--color-primary-50)]' : 'bg-neutral-100/70'}`}
                          style={{ width: `${pct}%` }}
                        />
                        <div className="relative flex items-center gap-3">
                          <span
                            className={`flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                              isLeader
                                ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]'
                                : 'bg-neutral-200 text-neutral-600'
                            }`}
                            aria-hidden
                          >
                            {idx < 3 ? idx + 1 : initials(p.name)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-neutral-800">{p.name}</p>
                            <p className="text-[11px] text-neutral-500">
                              {p.count} entr{p.count === 1 ? 'y' : 'ies'}
                            </p>
                          </div>
                          <span className="font-mono text-sm font-bold text-neutral-900">
                            {formatCurrency(p.total)}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            {/* By type */}
            <section className="rounded-2xl border border-neutral-200 bg-white p-5 lg:col-span-2">
              <div className="flex items-baseline justify-between">
                <h3 className="text-base font-semibold text-charcoal">By job type</h3>
                <span className="label-eyebrow">Breakdown</span>
              </div>
              {byType.length === 0 ? (
                <p className="mt-6 text-sm text-neutral-400">No per-type data.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {byType.map((t) => {
                    const pct = typeMax > 0 ? Math.max(4, (t.total / typeMax) * 100) : 0;
                    return (
                      <li key={t.jobType}>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-sm font-medium text-neutral-700">
                            {humanizeJobType(t.jobType)}
                          </span>
                          <span className="font-mono text-sm font-semibold text-neutral-900">
                            {formatCurrency(t.total)}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-100">
                            <div
                              aria-hidden
                              className="h-full rounded-full bg-[var(--color-primary)]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="shrink-0 text-[11px] text-neutral-400">
                            {t.count} entr{t.count === 1 ? 'y' : 'ies'}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Subcomponents
 * ------------------------------------------------------------------ */

function TotalCell({
  label,
  value,
  accent,
  span,
  tone,
}: {
  label: string;
  value: string;
  accent?: boolean;
  span?: boolean;
  tone?: 'warning' | 'info' | 'success';
}) {
  const dotClass =
    tone === 'warning'
      ? 'bg-[var(--status-warning-fg)]'
      : tone === 'info'
        ? 'bg-[var(--status-info-fg)]'
        : tone === 'success'
          ? 'bg-[var(--status-success-fg)]'
          : null;

  return (
    <div
      className={`flex flex-col justify-center gap-1 px-4 py-4 ${
        accent ? 'bg-[var(--color-primary-50)]' : 'bg-white'
      } ${span ? 'col-span-2 sm:col-span-1' : ''}`}
    >
      <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-section text-neutral-500">
        {dotClass && <span aria-hidden className={`size-2 rounded-full ${dotClass}`} />}
        {label}
      </span>
      <span
        className={`font-mono font-bold tabular-nums ${accent ? 'text-xl text-charcoal' : 'text-lg text-neutral-800'}`}
      >
        {value}
      </span>
    </div>
  );
}

function SummarySkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading summary">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-20 rounded-2xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <Skeleton className="h-72 rounded-2xl lg:col-span-3" />
        <Skeleton className="h-72 rounded-2xl lg:col-span-2" />
      </div>
    </div>
  );
}
