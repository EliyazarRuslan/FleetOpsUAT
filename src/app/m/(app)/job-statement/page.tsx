'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import StatTile from '@/components/mobile/StatTile';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';

interface StatementRow {
  submissionId: number;
  jobId: string;
  detailId: string | null;
  vehicleNumber: string | null;
  company: string | null;
  jobDate: string | null;
  numDetails: number | null;
  majorClaimTier: string | null;
  majorClaimAmount: number;
  tripAllowanceTotal: number;
  vehExpenseAmount: number;
  rplExpenseAmount: number;
  approvalStatus: string;
}

interface Statement {
  month: string;
  rows: StatementRow[];
  totals: { jobs: number; tripAllowance: number; majorClaims: number; expenses: number };
}

const SG_MONTH_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Singapore',
  year: 'numeric',
  month: '2-digit',
});

function currentMonthSg(): string {
  return SG_MONTH_FORMAT.format(new Date()).slice(0, 7);
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-SG', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

const sgd = (n: number) =>
  n.toLocaleString('en-SG', { style: 'currency', currency: 'SGD' });

const STATUS_STYLES: Record<string, string> = {
  APPROVED: 'bg-emerald-50 text-emerald-700',
  REJECTED: 'bg-red-50 text-red-600',
  PENDING: 'bg-amber-50 text-amber-700',
};

/**
 * Job Statement — the signed-in CCR/SRT's monthly allowance statement: one
 * card per claimed detailing job with the allowance breakdown (details count,
 * major-job claim tier, declared expenses), plus month totals. Data comes
 * from the same fc_runner_submissions rows Finance approves in Incentives.
 */
export default function JobStatementPage() {
  const [month, setMonth] = useState(currentMonthSg);
  const atCurrentMonth = month >= currentMonthSg();

  const { data, isLoading, error } = useQuery<Statement>({
    queryKey: ['mobile-job-statement', month],
    queryFn: () =>
      mobileApi.get<Statement>(`/api/mobile/job-statement?month=${encodeURIComponent(month)}`),
    staleTime: 30_000,
  });

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
      <MobileHeader title="Job Statement" />

      <div className="flex-1 space-y-4 p-4 pb-8">
        {/* Month switcher */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
            aria-label="Previous month"
            className="interactive flex size-11 items-center justify-center rounded-lg border border-[var(--color-warm-border)] bg-white text-neutral-600"
          >
            <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
          </button>
          <span className="text-sm font-semibold text-[var(--color-charcoal)]">{monthLabel(month)}</span>
          <button
            type="button"
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            disabled={atCurrentMonth}
            aria-label="Next month"
            className="interactive flex size-11 items-center justify-center rounded-lg border border-[var(--color-warm-border)] bg-white text-neutral-600 disabled:opacity-40"
          >
            <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
            </svg>
          </button>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner size="lg" />
          </div>
        ) : error ? (
          <p className="py-10 text-center text-sm text-red-600">
            {error instanceof MobileApiError ? error.message : 'Failed to load statement.'}
          </p>
        ) : !data || data.rows.length === 0 ? (
          <EmptyState
            title="No claims this month"
            description="When you submit a job with a trip allowance or major job claim, it appears here automatically."
          />
        ) : (
          <>
            {/* Month totals (rejected claims excluded) */}
            <div className="grid grid-cols-2 gap-2.5">
              <StatTile label="Jobs" value={data.totals.jobs} />
              <StatTile label="Total Allowance" value={sgd(data.totals.tripAllowance)} />
              <StatTile label="Major Job Claims" value={sgd(data.totals.majorClaims)} />
              <StatTile label="Expenses Declared" value={sgd(data.totals.expenses)} />
            </div>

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
