'use client';

import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import ResponsiveTable, { type ResponsiveColumn } from '@/components/ui/ResponsiveTable';
import TablePager from '@/components/ui/TablePager';
import StatusBadge from '@/components/ui/StatusBadge';
import Input from '@/components/ui/Input';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { formatCurrency } from '@/lib/utils';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import CompletedJobDetailModal from './_components/CompletedJobDetailModal';
import ApproveReopenDialog, { type ReopenTarget } from './_components/ApproveReopenDialog';

interface CompletedJob {
  id: string;
  jobDate: string | null;
  timeSlot: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  jobPic: string | null;
  jobScope: string | null;
  pickUpBy: string | null;
  detailId: string | null;
  taskStatus: string | null;
  runnerStatus: string | null;
  completedAt: string | null;
  submissionId: number | null;
  tripAllowanceTotal: number | null;
  claimApprovalStatus: string | null;
  source: string | null;
  reopenStatus?: string | null;
  reopenRequestedBy?: string | null;
}

// Must match the page size in /api/detailing/completed.
const PAGE_SIZE = 30;

const SLOT_LABEL: Record<string, string> = {
  '0930': '0930 – 1000',
  '1130': '1130 – 1200',
  '1330': '1330 – 1400',
  OPEN_RENTAL: 'Open Rental',
  CLOSE_RENTAL: 'Close Rental',
  SAFEKEEPING: 'Safekeeping Vehicle',
  RETURNS: 'Open / Close Rental',
  TEST_DRIVE: 'Test Drive / Self Drive',
  WAITLIST: 'Wait List',
};

function formatDate(v: string | null): string {
  if (!v) return '—';
  const d = new Date(v);
  if (isNaN(d.getTime())) return v;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

function formatDateTime(v: string | null): string {
  if (!v) return '—';
  const d = new Date(v);
  if (isNaN(d.getTime())) return v;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Singapore',
  });
}

// Pure row renderer — depends only on its argument + module-scope helpers, so
// it lives at module scope (rebuilding it each render would be wasted work).
const mobileCard = (r: CompletedJob) => (
  <div>
    <div className="flex items-start justify-between gap-2">
      <div>
        <p className="font-mono text-sm font-bold text-ink">{r.vehicleNumber ?? '—'}</p>
        <p className="mt-0.5 text-xs text-neutral-500">{r.company ?? '—'}</p>
        <p className="mt-0.5 text-2xs text-neutral-400">
          {formatDate(r.jobDate)} · {r.timeSlot ? SLOT_LABEL[r.timeSlot] ?? r.timeSlot : ''}
        </p>
      </div>
      {r.claimApprovalStatus && <StatusBadge status={r.claimApprovalStatus} />}
    </div>
    <div className="mt-2 flex items-center justify-between">
      <span className="text-xs text-neutral-500">CCR/SRT: {r.pickUpBy ?? '—'}</span>
      {r.tripAllowanceTotal != null && (
        <span className="font-mono text-sm font-bold text-ink">
          {formatCurrency(r.tripAllowanceTotal)}
        </span>
      )}
    </div>
  </div>
);

// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed unrelated state (data, loading, filters); reducer offers no cohesion benefit
export default function JobCompletedPage() {
  const [rows, setRows] = useState<CompletedJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [reopenTarget, setReopenTarget] = useState<ReopenTarget | null>(null);
  // Direct CCE reopen (distinct from approving a CCR/SRT request above).
  const [reopenJobTarget, setReopenJobTarget] = useState<CompletedJob | null>(null);
  const [reopening, setReopening] = useState(false);
  const queryClient = useQueryClient();
  // Reopen approval is a `detailing` action; the export belongs to this page's module.
  const canApproveReopen = useModulePermissions('detailing').canDo('approve-reopen');
  // A direct reopen is a plain status write on the job — the planner's Reopen
  // button does the same PATCH, and the server gates it on the `status` field
  // permission, not on an action key. Mirror that exactly.
  const canReopen = useModulePermissions('detailing').canEdit('status');
  const canExport = useModulePermissions('job-completed').canDo('export');

  const load = useCallback(async (signal?: AbortSignal): Promise<void> => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set('q', search);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      params.set('page', String(page));
      const res = await fetch(`/api/detailing/completed?${params}`, signal ? { signal } : undefined);
      if (!res.ok) throw new Error(`Failed to load completed jobs (HTTP ${res.status})`);
      const json = await res.json();
      if (json.success) {
        const nextTotal: number = json.pagination?.total ?? json.data.length;
        const nextPages = Math.max(1, Math.ceil(nextTotal / PAGE_SIZE));
        // A reopen can empty the last page — step back instead of showing nothing.
        if (page > nextPages) {
          setPage(nextPages);
          return;
        }
        setRows(json.data);
        setTotal(nextTotal);
        setPageCount(nextPages);
      }
    } catch (e) {
      if ((e as { name?: string }).name !== 'AbortError') console.error(e);
    } finally {
      setLoading(false);
    }
  }, [search, from, to, page]);

  useEffect(() => {
    const c = new AbortController();
    const t = setTimeout(() => void load(c.signal), 200);
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [load]);

  // Reopen — the job goes back to READY_RETURN, so it lands in the planner's
  // Ready To Return Vehicles section (that bucket keys off status +
  // ready_return_at, which PATCH re-stamps on the transition, restarting the
  // Day N clock and the 60-day window). job_date/time_slot are left alone.
  // The audit trail comes from the same logPatchAudit the planner write uses.
  const reopenJob = async (): Promise<void> => {
    if (!reopenJobTarget) return;
    const { id, vehicleNumber } = reopenJobTarget;
    setReopening(true);
    try {
      const res = await fetch('/api/detailing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: 'READY_RETURN' }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as { error?: string }).error || 'Reopen failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Reopen failed');
      toast.success(`${vehicleNumber || 'Job'} reopened — back in Ready To Return`);
      setReopenJobTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['detailing'] });
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Reopen failed');
    } finally {
      setReopening(false);
    }
  };

  const columns: ResponsiveColumn<CompletedJob>[] = [
    {
      key: 'vehicle',
      header: 'Vehicle',
      cell: (r) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-sm font-bold text-ink">{r.vehicleNumber ?? '—'}</span>
            {r.source === 'RECOVERY' && (
              <span className="rounded-full bg-[var(--status-warning-bg)] px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wide text-[var(--status-warning-fg)]">Recovery</span>
            )}
          </div>
          <div className="text-xs text-neutral-500">{r.vehicleModel ?? '—'}</div>
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Job date',
      cell: (r) => (
        <div className="text-xs">
          <div className="text-neutral-700">{formatDate(r.jobDate)}</div>
          <div className="text-neutral-400">{r.timeSlot ? SLOT_LABEL[r.timeSlot] ?? r.timeSlot : '—'}</div>
        </div>
      ),
      hideOnMd: true,
    },
    {
      key: 'customer',
      header: 'Customer',
      cell: (r) => (
        <div className="text-xs">
          <div className="text-neutral-700">{r.company ?? '—'}</div>
          <div className="text-neutral-500">Job PIC: {r.jobPic ?? '—'}</div>
        </div>
      ),
      hideOnMd: true,
    },
    {
      key: 'detail',
      header: 'Detail #',
      cell: (r) => (
        <span className="font-mono text-xs text-neutral-600">{r.detailId ?? '—'}</span>
      ),
      hideOnMd: true,
    },
    {
      key: 'runner',
      header: 'CCR/SRT',
      cell: (r) => (
        <span className="text-xs text-neutral-600">{r.pickUpBy ?? '—'}</span>
      ),
      hideOnMd: true,
    },
    {
      key: 'completed',
      header: 'Completed',
      cell: (r) => (
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-2xs text-neutral-500">{formatDateTime(r.completedAt)}</span>
          {r.reopenStatus === 'PENDING' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setReopenTarget({
                  id: r.id,
                  vehicleNumber: r.vehicleNumber,
                  reopenRequestedBy: r.reopenRequestedBy ?? null,
                });
              }}
              disabled={!canApproveReopen}
              title={canApproveReopen ? undefined : 'Not permitted for your role'}
              className="rounded-full bg-[var(--status-warning-bg)] px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-wide text-[var(--status-warning-fg)] transition-colors hover:bg-[var(--status-warning-border)] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-[var(--status-warning-border)]"
            >
              Pending Approval
            </button>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      widthClass: 'w-24',
      alignClass: 'text-right',
      // Recovery rows close through breakdown_cases, which has no equivalent
      // reopen — only detailing jobs get the button.
      cell: (r) =>
        r.source === 'RECOVERY' ? (
          <span className="text-neutral-300">—</span>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setReopenJobTarget(r);
            }}
            disabled={!canReopen}
            title={canReopen ? 'Reopen — job goes back to the planner’s Ready To Return section' : 'Not permitted for your role'}
            aria-label={`Reopen job ${r.vehicleNumber ?? ''}`}
            className="interactive inline-flex h-6 items-center rounded-md border border-neutral-200 bg-surface-raised px-2 text-3xs font-extrabold uppercase tracking-label text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-surface-raised"
          >
            Reopen
          </button>
        ),
    },
  ];

  return (
    <div className="space-y-5 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="Operations"
        title="Job Completed"
        description={`${total} record${total !== 1 ? 's' : ''} · Detailing & recovery jobs marked Completed`}
        actions={
          <ExportButton
            items={[{ type: 'job-completed', label: 'Completed Jobs' }]}
            disabled={!canExport}
            title={canExport ? undefined : 'Not permitted for your role'}
          />
        }
      />

      <div className="flex flex-wrap gap-2">
        <Input
          placeholder="Search vehicle / customer / detail #"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="w-full sm:w-72"
        />
        <Input
          type="date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            setPage(1);
          }}
          className="w-full sm:w-40"
          placeholder="From"
        />
        <Input
          type="date"
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            setPage(1);
          }}
          className="w-full sm:w-40"
          placeholder="To"
        />
      </div>

      <ResponsiveTable<CompletedJob>
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        mobileCard={mobileCard}
        onRowClick={(r) => setDetailId(r.id)}
        loading={loading}
        emptyTitle="No completed jobs"
        variant="list"
      />

      <TablePager
        page={page}
        pageCount={pageCount}
        onPage={setPage}
        total={total}
        pageSize={PAGE_SIZE}
        label="jobs"
      />

      <CompletedJobDetailModal jobId={detailId} onClose={() => setDetailId(null)} />

      <ApproveReopenDialog
        target={reopenTarget}
        onClose={() => setReopenTarget(null)}
        onApproved={() => {
          setReopenTarget(null);
          void load();
        }}
      />

      <ConfirmDialog
        open={reopenJobTarget !== null}
        onClose={() => setReopenJobTarget(null)}
        onConfirm={() => void reopenJob()}
        loading={reopening}
        variant="info"
        title={`Reopen ${reopenJobTarget?.vehicleNumber || 'this job'}?`}
        description={
          reopenJobTarget
            ? `The job returns to Ready To Return Vehicles on the Command Center planner and leaves this list.`
            : undefined
        }
        confirmLabel="Reopen to Ready To Return"
      />
    </div>
  );
}
