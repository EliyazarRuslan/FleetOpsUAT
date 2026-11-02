'use client';

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import StatusBadge from '@/components/ui/StatusBadge';
import ResponsiveTable, { type ResponsiveColumn } from '@/components/ui/ResponsiveTable';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { formatCurrency } from '@/lib/utils';
import { humanizeRole } from '@/app/(dashboard)/settings/_lib/types';
import { useModulePermissions } from '@/hooks/useModulePermissions';

/* ------------------------------------------------------------------ *
 * Types
 * ------------------------------------------------------------------ */

type LedgerStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAID';

interface IncentiveLedgerRow {
  id: number | string;
  driverName?: string | null;
  userId?: number | string | null;
  jobId?: string | null;
  jobType: string;
  role?: string | null;
  amount: number;
  status: LedgerStatus;
  periodMonth?: string | null;
  createdAt: string;
  approvedAt?: string | null;
  paidAt?: string | null;
}

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

type LedgerAction = 'approve' | 'reject' | 'paid';

const LEDGER_QUERY_KEY = ['incentive-ledger'] as const;

const STATUS_OPTIONS = [
  { label: 'All statuses', value: '' },
  { label: 'Pending', value: 'PENDING' },
  { label: 'Approved', value: 'APPROVED' },
  { label: 'Rejected', value: 'REJECTED' },
  { label: 'Paid', value: 'PAID' },
];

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

function roleLabel(role?: string | null): string {
  if (!role) return '—';
  if (role.toUpperCase() === 'ANY') return 'Any role';
  return humanizeRole(role);
}

function formatStamp(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

/** Most-recent meaningful timestamp to show in the "Updated" column. */
function effectiveStamp(row: IncentiveLedgerRow): { label: string; value: string | null | undefined } {
  if (row.status === 'PAID') return { label: 'Paid', value: row.paidAt };
  if (row.status === 'APPROVED') return { label: 'Approved', value: row.approvedAt };
  return { label: 'Created', value: row.createdAt };
}

/* ------------------------------------------------------------------ *
 * Tab
 * ------------------------------------------------------------------ */

export default function LedgerTab() {
  const { canDo } = useModulePermissions('incentives');
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('');
  const [periodMonth, setPeriodMonth] = useState('');
  const [jobType, setJobType] = useState('');
  const [pendingAction, setPendingAction] = useState<{ id: number | string; action: LedgerAction } | null>(null);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<ApiResponse<IncentiveLedgerRow[]>>({
    queryKey: [...LEDGER_QUERY_KEY, { status, periodMonth, jobType }],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (periodMonth) params.set('periodMonth', periodMonth);
      if (jobType.trim()) params.set('jobType', jobType.trim());
      const res = await fetch(`/api/incentive-ledger?${params.toString()}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to load ledger');
      }
      return res.json();
    },
  });

  const mutation = useMutation({
    mutationFn: async ({ id, action }: { id: number | string; action: LedgerAction }) => {
      const res = await fetch(`/api/incentive-ledger/${id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const errBody: ApiResponse<unknown> = await res.json().catch(() => ({ success: false }) as ApiResponse<unknown>);
        throw new Error(errBody.error ?? 'Action failed');
      }
      const payload: ApiResponse<unknown> = await res.json();
      if (!payload.success) throw new Error(payload.error ?? 'Action failed');
      return payload;
    },
    onSuccess: (_payload, variables) => {
      const verb =
        variables.action === 'approve'
          ? 'approved'
          : variables.action === 'reject'
            ? 'rejected'
            : 'marked paid';
      toast.success(`Incentive ${verb}`);
      queryClient.invalidateQueries({ queryKey: LEDGER_QUERY_KEY });
      setPendingAction(null);
    },
    onError: (e: unknown) => {
      toast.error(e instanceof Error ? e.message : 'Action failed');
      setPendingAction(null);
    },
  });

  const rows = useMemo(() => data?.data ?? [], [data]);
  const errorMsg = isError
    ? error instanceof Error
      ? error.message
      : 'Failed to load ledger'
    : data && !data.success
      ? data.error ?? 'Failed to load ledger'
      : null;

  const runAction = (id: number | string, action: LedgerAction) => {
    setPendingAction({ id, action });
    mutation.mutate({ id, action });
  };

  const isBusy = (id: number | string, action: LedgerAction) =>
    mutation.isPending && pendingAction?.id === id && pendingAction?.action === action;

  const renderActions = (row: IncentiveLedgerRow) => {
    const anyPendingForRow = mutation.isPending && pendingAction?.id === row.id;
    if (row.status === 'PENDING') {
      return (
        <div className="flex gap-1.5">
          <Button
            variant="ghost"
            size="compact"
            className="bg-[var(--status-success-bg)] text-[var(--status-success-fg)] hover:bg-[var(--status-success-border)]"
            loading={isBusy(row.id, 'approve')}
            disabled={anyPendingForRow || !canDo('ledger-approve')}
            title={canDo('ledger-approve') ? undefined : 'Not permitted for your role'}
            onClick={() => runAction(row.id, 'approve')}
            aria-label={`Approve incentive #${row.id}`}
          >
            Approve
          </Button>
          <Button
            variant="ghost"
            size="compact"
            className="bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-border)]"
            loading={isBusy(row.id, 'reject')}
            disabled={anyPendingForRow || !canDo('ledger-reject')}
            title={canDo('ledger-reject') ? undefined : 'Not permitted for your role'}
            onClick={() => runAction(row.id, 'reject')}
            aria-label={`Reject incentive #${row.id}`}
          >
            Reject
          </Button>
        </div>
      );
    }
    if (row.status === 'APPROVED') {
      return (
        <Button
          variant="ghost"
          size="compact"
          className="bg-[var(--status-info-bg)] text-[var(--status-info-fg)] hover:bg-[var(--status-info-border)]"
          loading={isBusy(row.id, 'paid')}
          disabled={anyPendingForRow || !canDo('ledger-paid')}
          title={canDo('ledger-paid') ? undefined : 'Not permitted for your role'}
          onClick={() => runAction(row.id, 'paid')}
          aria-label={`Mark incentive #${row.id} paid`}
        >
          Mark Paid
        </Button>
      );
    }
    return <span className="text-xs text-neutral-400">—</span>;
  };

  const columns: ResponsiveColumn<IncentiveLedgerRow>[] = [
    {
      key: 'person',
      header: 'Person',
      cell: (r) => (
        <div>
          <div className="text-sm font-semibold text-ink">{r.driverName ?? '—'}</div>
          <div className="text-xs text-neutral-500">
            {r.jobId ? <span className="font-mono">{r.jobId}</span> : '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'jobType',
      header: 'Job Type',
      cell: (r) => <span className="text-sm text-neutral-700">{humanizeJobType(r.jobType)}</span>,
      hideOnMd: true,
    },
    {
      key: 'role',
      header: 'Role',
      cell: (r) => <span className="text-sm text-neutral-700">{roleLabel(r.role)}</span>,
      hideOnMd: true,
    },
    {
      key: 'amount',
      header: 'Amount',
      alignClass: 'text-right',
      cell: (r) => (
        <span className="font-mono font-semibold text-ink">{formatCurrency(r.amount)}</span>
      ),
    },
    {
      key: 'period',
      header: 'Period',
      cell: (r) => <span className="font-mono text-xs text-neutral-600">{r.periodMonth ?? '—'}</span>,
      hideOnMd: true,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'updated',
      header: 'Updated',
      cell: (r) => {
        const stamp = effectiveStamp(r);
        return (
          <div className="text-xs text-neutral-600">
            <span className="text-3xs font-semibold uppercase tracking-section text-neutral-400">
              {stamp.label}
            </span>
            <div>{formatStamp(stamp.value)}</div>
          </div>
        );
      },
      hideOnMd: true,
    },
    {
      key: 'actions',
      header: 'Actions',
      alignClass: 'text-right',
      cell: renderActions,
    },
  ];

  const mobileCard = (r: IncentiveLedgerRow) => (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-ink">{r.driverName ?? '—'}</p>
          <p className="mt-0.5 text-xs text-neutral-500">
            {humanizeJobType(r.jobType)} · {roleLabel(r.role)}
          </p>
          {r.jobId && <p className="mt-0.5 font-mono text-2xs text-neutral-400">{r.jobId}</p>}
        </div>
        <StatusBadge status={r.status} />
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="font-mono text-sm font-bold text-ink">{formatCurrency(r.amount)}</span>
        <span className="font-mono text-xs text-neutral-400">{r.periodMonth ?? '—'}</span>
      </div>
      {(r.status === 'PENDING' || r.status === 'APPROVED') && (
        <div className="mt-3 border-t border-neutral-100 pt-3">{renderActions(r)}</div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Select
          label="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={STATUS_OPTIONS}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ledger-period" className="label-th">
            Period month
          </label>
          <input
            id="ledger-period"
            type="month"
            value={periodMonth}
            onChange={(e) => setPeriodMonth(e.target.value)}
            className="h-9 w-full rounded-lg border border-neutral-200 bg-surface-raised px-3 text-sm text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ledger-jobtype" className="label-th">
            Job type
          </label>
          <input
            id="ledger-jobtype"
            type="text"
            value={jobType}
            onChange={(e) => setJobType(e.target.value)}
            placeholder="e.g. RECOVERY"
            maxLength={60}
            className="h-9 w-full rounded-lg border border-neutral-200 bg-surface-raised px-3 text-sm text-ink placeholder:text-neutral-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1"
          />
        </div>
      </div>

      <ResponsiveTable<IncentiveLedgerRow>
        data={rows}
        columns={columns}
        rowKey={(r) => String(r.id)}
        mobileCard={mobileCard}
        loading={isLoading && !data}
        error={errorMsg && !isFetching ? errorMsg : null}
        onRetry={() => refetch()}
        emptyTitle="No incentive entries"
        emptyDescription="Adjust the filters above to widen the search."
        variant="list"
      />
    </div>
  );
}
