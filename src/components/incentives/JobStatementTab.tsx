'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import StatusBadge from '@/components/ui/StatusBadge';
import ResponsiveTable, { type ResponsiveColumn } from '@/components/ui/ResponsiveTable';
import Select from '@/components/ui/Select';
import { formatCurrency } from '@/lib/utils';

/* ------------------------------------------------------------------ *
 * Types
 * ------------------------------------------------------------------ */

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
  ccrEmail: string | null;
  ccrName: string | null;
}

interface Statement {
  month: string | null;
  rows: StatementRow[];
  totals: { jobs: number; tripAllowance: number; majorClaims: number; expenses: number };
}

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

function currentMonthSg(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Singapore',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .slice(0, 7);
}

const statusTone = (status: string): 'success' | 'danger' | 'warning' =>
  status === 'APPROVED' ? 'success' : status === 'REJECTED' ? 'danger' : 'warning';

/**
 * Incentives → Job Statement: per-CCR monthly allowance statement built from
 * the same claim rows as the CCR Claims tab, presented as a statement —
 * allowance breakdown per job (trip allowance, major-job claim, declared
 * expenses) plus month totals. Mirrors the mobile Job Statement screen.
 */
export default function JobStatementTab() {
  const [month, setMonth] = useState(currentMonthSg);
  const [ccr, setCcr] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['incentive-job-statement', month, ccr],
    queryFn: async (): Promise<Statement> => {
      const params = new URLSearchParams({ month });
      if (ccr) params.set('ccr', ccr);
      const res = await fetch(`/api/incentives/job-statement?${params.toString()}`);
      const json = (await res.json()) as ApiResponse<Statement>;
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error ?? 'Failed to load job statement');
      }
      return json.data;
    },
    staleTime: 30_000,
  });

  // CCR filter options come from the loaded month so the dropdown always
  // matches the data on screen (no separate people endpoint needed).
  const ccrOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of data?.rows ?? []) {
      if (row.ccrEmail && !seen.has(row.ccrEmail)) {
        seen.set(row.ccrEmail, row.ccrName ?? row.ccrEmail);
      }
    }
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data?.rows]);

  const breakdownCell = (r: StatementRow) => {
    const base = Math.max(0, r.tripAllowanceTotal - r.majorClaimAmount);
    const expenses = r.vehExpenseAmount + r.rplExpenseAmount;
    return (
      <div className="text-xs text-neutral-600">
        <p>
          Trip{r.numDetails ? ` · ${r.numDetails} detail${r.numDetails === 1 ? '' : 's'}` : ''}: {formatCurrency(base)}
        </p>
        {r.majorClaimAmount > 0 && (
          <p>Major{r.majorClaimTier ? ` (${r.majorClaimTier})` : ''}: {formatCurrency(r.majorClaimAmount)}</p>
        )}
        {expenses > 0 && <p>Expenses: {formatCurrency(expenses)}</p>}
      </div>
    );
  };

  const columns: ResponsiveColumn<StatementRow>[] = [
    {
      key: 'ccr',
      header: 'CCR',
      cell: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{r.ccrName ?? r.ccrEmail ?? '—'}</p>
          {r.ccrName && r.ccrEmail && (
            <p className="truncate text-xs text-neutral-400">{r.ccrEmail}</p>
          )}
        </div>
      ),
    },
    { key: 'jobDate', header: 'Date', cell: (r) => r.jobDate ?? '—' },
    { key: 'vehicle', header: 'Vehicle', cell: (r) => r.vehicleNumber ?? '—' },
    { key: 'company', header: 'Company', cell: (r) => r.company ?? '—', hideOnMd: true },
    { key: 'breakdown', header: 'Breakdown', cell: breakdownCell },
    {
      key: 'total',
      header: 'Allowance',
      alignClass: 'text-right',
      cell: (r) => (
        <span className="font-semibold tabular-nums">{formatCurrency(r.tripAllowanceTotal)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => <StatusBadge tone={statusTone(r.approvalStatus)}>{r.approvalStatus}</StatusBadge>,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-neutral-500">
          Month
          <input
            type="month"
            value={month}
            max={currentMonthSg()}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="h-9 rounded-lg border border-[var(--color-warm-border)] bg-white px-3 text-sm text-neutral-800"
          />
        </label>
        <div className="min-w-44">
          <Select
            label="CCR"
            value={ccr}
            onChange={(e) => setCcr(e.target.value)}
            options={[
              { value: '', label: 'All CCRs' },
              ...ccrOptions.map(([email, name]) => ({ value: email, label: name })),
            ]}
          />
        </div>
      </div>

      {/* Month totals (rejected claims excluded) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Jobs', value: String(data?.totals.jobs ?? 0) },
          { label: 'Total Allowance', value: formatCurrency(data?.totals.tripAllowance ?? 0) },
          { label: 'Major Job Claims', value: formatCurrency(data?.totals.majorClaims ?? 0) },
          { label: 'Expenses Declared', value: formatCurrency(data?.totals.expenses ?? 0) },
        ].map((t) => (
          <div key={t.label} className="card px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-label text-neutral-400">{t.label}</p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-[var(--color-charcoal)]">{t.value}</p>
          </div>
        ))}
      </div>

      <ResponsiveTable
        columns={columns}
        data={data?.rows ?? []}
        rowKey={(r) => String(r.submissionId)}
        loading={isLoading}
        error={error instanceof Error ? error.message : error ? 'Failed to load job statement' : null}
        empty={<p className="py-8 text-center text-sm text-neutral-500">No claims for this month.</p>}
        mobileCard={(r) => (
          <div className="card space-y-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{r.vehicleNumber ?? r.detailId ?? r.jobId}</p>
                <p className="truncate text-xs text-neutral-500">
                  {[r.ccrName ?? r.ccrEmail, r.jobDate].filter(Boolean).join(' · ') || '—'}
                </p>
              </div>
              <StatusBadge tone={statusTone(r.approvalStatus)} size="sm">{r.approvalStatus}</StatusBadge>
            </div>
            {breakdownCell(r)}
            <p className="border-t border-[var(--color-warm-border)] pt-1.5 text-sm font-semibold tabular-nums">
              {formatCurrency(r.tripAllowanceTotal)}
            </p>
          </div>
        )}
      />
    </div>
  );
}
