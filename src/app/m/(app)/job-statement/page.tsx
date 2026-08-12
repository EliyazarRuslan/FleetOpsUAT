'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import StatTile from '@/components/mobile/StatTile';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import ColumnChart, { type ColumnDatum, type ColumnSeries } from '@/components/charts/ColumnChart';
import { CAT_PALETTE } from '@/components/charts/chart-tokens';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';

interface StatementRow {
  submissionId: number;
  jobId: string;
  detailId: string | null;
  vehicleNumber: string | null;
  company: string | null;
  jobDate: string | null;
  submittedAt: string | null;
  numDetails: number | null;
  majorClaimTier: string | null;
  majorClaimAmount: number;
  tripAllowanceTotal: number;
  vehExpenseAmount: number;
  rplExpenseAmount: number;
  approvalStatus: string;
}

interface Statement {
  rows: StatementRow[];
  totals: { jobs: number; tripAllowance: number; majorClaims: number; expenses: number };
}

/* ── SG date helpers (plain string math on YYYY-MM-DD) ─────────────────── */

const SG_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Singapore',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function todaySg(): string {
  return SG_DATE_FORMAT.format(new Date());
}

function toUtcDate(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function toIso(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function shiftDays(date: string, delta: number): string {
  const d = toUtcDate(date);
  d.setUTCDate(d.getUTCDate() + delta);
  return toIso(d);
}

/** Monday of the week containing `date`. */
function weekStart(date: string): string {
  const d = toUtcDate(date);
  const dow = (d.getUTCDay() + 6) % 7; // Mon=0 … Sun=6
  d.setUTCDate(d.getUTCDate() - dow);
  return toIso(d);
}

function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

function monthEnd(date: string): string {
  const [y, m] = date.split('-').map(Number);
  return toIso(new Date(Date.UTC(y, m, 0)));
}

function shiftMonths(date: string, delta: number): string {
  const [y, m] = date.split('-').map(Number);
  return toIso(new Date(Date.UTC(y, m - 1 + delta, 1)));
}

/** Every date from `from` to `to` inclusive. */
function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to; d = shiftDays(d, 1)) days.push(d);
  return days;
}

/* ── Period model — scope + anchor date derive the fetch range ─────────── */

type Scope = 'month' | 'week' | 'day';

const SCOPES: { key: Scope; label: string }[] = [
  { key: 'month', label: 'Month' },
  { key: 'week', label: 'Week' },
  { key: 'day', label: 'Day' },
];

interface Period {
  from: string;
  to: string;
}

function periodFor(scope: Scope, anchor: string): Period {
  if (scope === 'month') return { from: monthStart(anchor), to: monthEnd(anchor) };
  if (scope === 'week') {
    const start = weekStart(anchor);
    return { from: start, to: shiftDays(start, 6) };
  }
  return { from: anchor, to: anchor };
}

function shiftPeriod(scope: Scope, anchor: string, delta: number): string {
  if (scope === 'month') return shiftMonths(anchor, delta);
  if (scope === 'week') return shiftDays(weekStart(anchor), delta * 7);
  return shiftDays(anchor, delta);
}

/* ── Labels & money formats (hoisted — one formatter per shape) ────────── */

const MONTH_LABEL = new Intl.DateTimeFormat('en-SG', {
  month: 'long', year: 'numeric', timeZone: 'UTC',
});
const DAY_LABEL = new Intl.DateTimeFormat('en-SG', {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});
const SHORT_DAY_LABEL = new Intl.DateTimeFormat('en-SG', {
  day: 'numeric', month: 'short', timeZone: 'UTC',
});
const WEEKDAY_LABEL = new Intl.DateTimeFormat('en-SG', {
  weekday: 'short', day: 'numeric', timeZone: 'UTC',
});

function periodLabel(scope: Scope, period: Period): string {
  if (scope === 'month') return MONTH_LABEL.format(toUtcDate(period.from));
  if (scope === 'week') {
    return `${SHORT_DAY_LABEL.format(toUtcDate(period.from))} – ${SHORT_DAY_LABEL.format(toUtcDate(period.to))} ${period.to.slice(0, 4)}`;
  }
  return DAY_LABEL.format(toUtcDate(period.from));
}

const SGD_FORMAT = new Intl.NumberFormat('en-SG', { style: 'currency', currency: 'SGD' });
const SGD_COMPACT = new Intl.NumberFormat('en-SG', {
  style: 'currency', currency: 'SGD', notation: 'compact', maximumFractionDigits: 1,
});

const sgd = (n: number) => SGD_FORMAT.format(n);

const STATUS_STYLES: Record<string, string> = {
  APPROVED: 'bg-emerald-50 text-emerald-700',
  REJECTED: 'bg-red-50 text-red-600',
  PENDING: 'bg-amber-50 text-amber-700',
};

/* ── Chart — daily allowance columns, base + major stacked ─────────────── */

// Slots 0 and 1 of the validated categorical palette; a claim's identity keeps
// its hue across scopes and filters (color follows the entity, never rank).
const CHART_SERIES: ColumnSeries[] = [
  { key: 'trip', label: 'Trip allowance', color: CAT_PALETTE[0] },
  { key: 'major', label: 'Major claims', color: CAT_PALETTE[1] },
];

/** Bucket non-rejected claims per day; zero-fill so the axis shows the whole period. */
function dailyBuckets(rows: StatementRow[], period: Period): ColumnDatum[] {
  const byDay = new Map<string, { trip: number; major: number }>(
    eachDay(period.from, period.to).map((d) => [d, { trip: 0, major: 0 }]),
  );
  for (const row of rows) {
    if (row.approvalStatus === 'REJECTED') continue;
    const day = row.jobDate ?? row.submittedAt?.slice(0, 10) ?? null;
    const bucket = day === null ? undefined : byDay.get(day);
    if (!bucket) continue;
    bucket.major += row.majorClaimAmount;
    bucket.trip += Math.max(0, row.tripAllowanceTotal - row.majorClaimAmount);
  }
  return [...byDay.entries()].map(([label, values]) => ({ label, values }));
}

function AllowanceChart({ rows, scope, period }: { rows: StatementRow[]; scope: Scope; period: Period }) {
  const data = dailyBuckets(rows, period);
  const formatLabel = (raw: string) =>
    scope === 'week' ? WEEKDAY_LABEL.format(toUtcDate(raw)) : String(toUtcDate(raw).getUTCDate());
  return (
    <div className="card space-y-1 p-4">
      <p className="crm-caption">Allowance per day</p>
      <ColumnChart
        data={data}
        series={CHART_SERIES}
        stacked
        height={190}
        viewWidth={360}
        valueFormat={sgd}
        axisFormat={(v) => SGD_COMPACT.format(v)}
        formatLabel={formatLabel}
      />
    </div>
  );
}

/* ── Page chrome — scope tabs + period stepper ─────────────────────────── */

function ScopeTabs({ scope, onScope }: { scope: Scope; onScope: (s: Scope) => void }) {
  return (
    <div
      role="tablist"
      aria-label="Statement period"
      className="grid grid-cols-3 rounded-lg border border-[var(--color-warm-border)] bg-white p-1"
    >
      {SCOPES.map((s) => (
        <button
          key={s.key}
          type="button"
          role="tab"
          aria-selected={scope === s.key}
          onClick={() => onScope(s.key)}
          className={`interactive min-h-[36px] rounded-md text-xs font-semibold ${
            scope === s.key
              ? 'bg-[var(--color-charcoal)] text-white'
              : 'text-neutral-500'
          }`}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}

function PeriodNav({
  label,
  atLatest,
  onShift,
}: {
  label: string;
  atLatest: boolean;
  onShift: (delta: number) => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <button
        type="button"
        onClick={() => onShift(-1)}
        aria-label="Previous period"
        className="interactive flex size-11 items-center justify-center rounded-lg border border-[var(--color-warm-border)] bg-white text-neutral-600"
      >
        <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
        </svg>
      </button>
      <span className="text-sm font-semibold text-[var(--color-charcoal)]">{label}</span>
      <button
        type="button"
        onClick={() => onShift(1)}
        disabled={atLatest}
        aria-label="Next period"
        className="interactive flex size-11 items-center justify-center rounded-lg border border-[var(--color-warm-border)] bg-white text-neutral-600 disabled:opacity-40"
      >
        <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
        </svg>
      </button>
    </div>
  );
}

const EMPTY_COPY: Record<Scope, { title: string; description: string }> = {
  month: {
    title: 'No claims this month',
    description: 'When you submit a job with a trip allowance or major job claim, it appears here automatically.',
  },
  week: {
    title: 'No claims this week',
    description: 'Claims from jobs dated in this week appear here automatically.',
  },
  day: {
    title: 'No claims on this day',
    description: 'Claims from jobs dated on this day appear here automatically.',
  },
};

/**
 * Job Statement — the signed-in CCR/SRT's allowance statement, filterable by
 * month, week or day: one card per claimed detailing job with the allowance
 * breakdown (details count, major-job claim tier, declared expenses), period
 * totals, and a daily allowance chart for tracking incentive performance.
 * Data comes from the same fc_runner_submissions rows Finance approves in
 * Incentives.
 */
export default function JobStatementPage() {
  const [scope, setScope] = useState<Scope>('month');
  const [anchor, setAnchor] = useState(todaySg);

  const period = periodFor(scope, anchor);
  const atLatest = period.to >= todaySg();

  const { data, isLoading, error } = useQuery<Statement>({
    queryKey: ['mobile-job-statement', period.from, period.to],
    queryFn: () =>
      mobileApi.get<Statement>(
        scope === 'month'
          ? `/api/mobile/job-statement?month=${encodeURIComponent(anchor.slice(0, 7))}`
          : `/api/mobile/job-statement?from=${period.from}&to=${period.to}`,
      ),
    staleTime: 30_000,
  });

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
      <MobileHeader title="Job Statement" />

      <div className="flex-1 space-y-4 p-4 pb-8">
        <ScopeTabs
          scope={scope}
          onScope={(next) => {
            // Re-anchor to today so switching scope always lands on the
            // current period, not a stale month-old anchor.
            setScope(next);
            setAnchor(todaySg());
          }}
        />

        <PeriodNav
          label={periodLabel(scope, period)}
          atLatest={atLatest}
          onShift={(delta) => setAnchor((a) => shiftPeriod(scope, a, delta))}
        />

        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner size="lg" />
          </div>
        ) : error ? (
          <p className="py-10 text-center text-sm text-red-600">
            {error instanceof MobileApiError ? error.message : 'Failed to load statement.'}
          </p>
        ) : !data || data.rows.length === 0 ? (
          <EmptyState title={EMPTY_COPY[scope].title} description={EMPTY_COPY[scope].description} />
        ) : (
          <>
            {/* Period totals (rejected claims excluded) */}
            <div className="grid grid-cols-2 gap-2.5">
              <StatTile label="Jobs" value={data.totals.jobs} />
              <StatTile label="Total Allowance" value={sgd(data.totals.tripAllowance)} />
              <StatTile label="Major Job Claims" value={sgd(data.totals.majorClaims)} />
              <StatTile label="Expenses Declared" value={sgd(data.totals.expenses)} />
            </div>

            {/* Incentive performance — one bar per day; a single-day view has
                nothing to compare, so the chart only rides month/week. */}
            {scope !== 'day' && <AllowanceChart rows={data.rows} scope={scope} period={period} />}

            {/* Per-job breakdown */}
            <ul className="space-y-2.5">
              {data.rows.map((row) => {
                const expenses = row.vehExpenseAmount + row.rplExpenseAmount;
                const base = Math.max(0, row.tripAllowanceTotal - row.majorClaimAmount);
                return (
                  <li key={row.submissionId} className="card space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[var(--color-charcoal)]">
                          {row.vehicleNumber ?? row.detailId ?? row.jobId}
                        </p>
                        <p className="truncate text-xs text-neutral-500">
                          {[row.jobDate, row.company].filter(Boolean).join(' · ') || '—'}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-sm px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-label ${STATUS_STYLES[row.approvalStatus] ?? STATUS_STYLES.PENDING}`}
                      >
                        {row.approvalStatus}
                      </span>
                    </div>

                    <dl className="space-y-1 border-t border-[var(--color-warm-border)] pt-2 text-xs">
                      <div className="flex justify-between text-neutral-600">
                        <dt>
                          Trip allowance{row.numDetails ? ` · ${row.numDetails} detail${row.numDetails === 1 ? '' : 's'}` : ''}
                        </dt>
                        <dd className="tabular-nums">{sgd(base)}</dd>
                      </div>
                      {row.majorClaimAmount > 0 && (
                        <div className="flex justify-between text-neutral-600">
                          <dt>Major job claim{row.majorClaimTier ? ` (${row.majorClaimTier})` : ''}</dt>
                          <dd className="tabular-nums">{sgd(row.majorClaimAmount)}</dd>
                        </div>
                      )}
                      {expenses > 0 && (
                        <div className="flex justify-between text-neutral-600">
                          <dt>Expenses declared</dt>
                          <dd className="tabular-nums">{sgd(expenses)}</dd>
                        </div>
                      )}
                      <div className="flex justify-between border-t border-[var(--color-warm-border)] pt-1 font-semibold text-[var(--color-charcoal)]">
                        <dt>Total allowance</dt>
                        <dd className="tabular-nums">{sgd(row.tripAllowanceTotal)}</dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
