'use client';

import { Skeleton } from '@/components/ui/Skeleton';
import { formatCurrency } from '@/lib/utils';
import {
  humanizeJobType,
  initials,
  type PersonSummary,
  type SummaryTotals,
  type TypeSummary,
} from './summary.helpers';
import { CspDiv } from '@/components/security/Csp';


/* ------------------------------------------------------------------ *
 * Period selector
 * ------------------------------------------------------------------ */

export function PeriodSelector({
  periodMonth,
  onChange,
}: {
  periodMonth: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 sm:max-w-xs">
      <label htmlFor="summary-period" className="label-th">
        Period month
      </label>
      <input
        id="summary-period"
        type="month"
        value={periodMonth}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
      />
      <p className="text-xs text-neutral-500">
        {periodMonth ? `Showing ${periodMonth}` : 'Showing all periods'}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Totals strip
 * ------------------------------------------------------------------ */

export function TotalsStrip({ totals }: { totals: SummaryTotals }) {
  return (
    <section
      aria-label="Period totals"
      className="signature-stats grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-[var(--color-warm-border)] bg-[var(--color-warm-border)] sm:grid-cols-5"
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
  );
}

const TONE_DOT: Record<'warning' | 'info' | 'success', string> = {
  warning: 'bg-[var(--status-warning-fg)]',
  info: 'bg-[var(--status-info-fg)]',
  success: 'bg-[var(--status-success-fg)]',
};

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
  const dotClass = tone ? TONE_DOT[tone] : null;

  return (
    <div
      className={`signature-stat flex flex-col justify-center gap-1 px-4 py-4 ${
        accent ? 'bg-[var(--color-primary-50)]' : 'bg-white'
      } ${span ? 'col-span-2 sm:col-span-1' : ''}`}
    >
      <span className="signature-label inline-flex items-center gap-1.5 text-3xs font-semibold uppercase tracking-section text-neutral-500">
        {dotClass && <span aria-hidden className={`size-2 rounded-full ${dotClass}`} />}
        {label}
      </span>
      <span
        className={`signature-value font-mono font-bold tabular-nums ${accent ? 'text-xl text-charcoal' : 'text-lg text-neutral-800'}`}
      >
        {value}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Leaderboard (by person)
 * ------------------------------------------------------------------ */

export function Leaderboard({
  byPerson,
  topPersonTotal,
}: {
  byPerson: PersonSummary[];
  topPersonTotal: number;
}) {
  return (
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
                <CspDiv
                  aria-hidden
                  className={`absolute inset-y-0 left-0 ${isLeader ? 'bg-[var(--color-primary-50)]' : 'bg-neutral-100/70'}`}
                  style={{ width: `${pct}%` }}
                />
                <div className="relative flex items-center gap-3">
                  <span
                    className={`flex size-7 shrink-0 items-center justify-center rounded-full text-2xs font-bold ${
                      isLeader
                        ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                        : 'bg-neutral-200 text-neutral-600'
                    }`}
                    aria-hidden
                  >
                    {idx < 3 ? idx + 1 : initials(p.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-neutral-800">{p.name}</p>
                    <p className="text-2xs text-neutral-500">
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
  );
}

/* ------------------------------------------------------------------ *
 * By job type
 * ------------------------------------------------------------------ */

export function ByTypeChart({ byType, typeMax }: { byType: TypeSummary[]; typeMax: number }) {
  return (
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
                    <CspDiv
                      aria-hidden
                      className="h-full rounded-full bg-[var(--color-primary)]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="shrink-0 text-2xs text-neutral-400">
                    {t.count} entr{t.count === 1 ? 'y' : 'ies'}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ *
 * Loading skeleton
 * ------------------------------------------------------------------ */

export function SummarySkeleton() {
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
