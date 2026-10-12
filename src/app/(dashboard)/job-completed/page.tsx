'use client';

import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import ResponsiveTable, { type ResponsiveColumn } from '@/components/ui/ResponsiveTable';
import TablePager from '@/components/ui/TablePager';
import StatusBadge from '@/components/ui/StatusBadge';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { PlateCell, RefCell, TruncCell } from '@/components/ui/table';
import { toast } from '@/components/ui/Toast';
import { formatCurrency } from '@/lib/utils';
import { fmtDateTime } from '@/lib/format/date';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import CompletedJobDetailModal from './_components/CompletedJobDetailModal';
import ApproveReopenDialog, { type ReopenTarget } from './_components/ApproveReopenDialog';
import CompletedJobRowActions from './_components/CompletedJobRowActions';
import JobCompletedFilters, { type JobCompletedFilterValues } from './_components/JobCompletedFilters';
import { jobDateLabel } from './_components/completedJobDetail.format';
import type { CompletedJob } from './_components/completedJobList.types';

// Must match the page size in /api/detailing/completed.
const PAGE_SIZE = 30;

const NO_FILTERS: JobCompletedFilterValues = { q: '', from: '', to: '' };

function VehicleCell({ job }: { job: CompletedJob }) {
  return (
    <div className="min-w-[7.5rem]">
      <div className="flex items-center gap-1.5">
        <PlateCell plate={job.vehicleNumber} />
        {job.source === 'RECOVERY' && <StatusBadge tone="warning" size="sm">Recovery</StatusBadge>}
      </div>
      <TruncCell text={job.vehicleModel} className="max-w-[8.5rem] text-xs text-neutral-500" />
      {/* The job date column only shows from xl; without it repeat visits to one plate look identical. */}
      <p className="whitespace-nowrap text-xs tabular-nums text-neutral-500 xl:hidden">{jobDateLabel(job.jobDate, job.timeSlot)}</p>
    </div>
  );
}

// The reopen badge stacks under the date so the column stays narrow enough
// for the table to fit the card at 1280px without sideways scrolling.
function CompletedCell({ job }: { job: CompletedJob }) {
  return (
    <div className="flex flex-col items-start gap-1 whitespace-nowrap">
      <span className="text-xs tabular-nums text-neutral-600">{fmtDateTime(job.completedAt, '—')}</span>
      {job.reopenStatus === 'PENDING' && <StatusBadge tone="warning" size="sm">Reopen requested</StatusBadge>}
    </div>
  );
}

// Job date with the Detail # stacked beneath it (Detail # is also in the detail modal).
function JobCell({ job }: { job: CompletedJob }) {
  return (
    <div className="whitespace-nowrap text-xs">
      <div className="tabular-nums text-neutral-700">{jobDateLabel(job.jobDate, job.timeSlot)}</div>
      <RefCell value={job.detailId} className="text-neutral-500" />
    </div>
  );
}

interface ColumnHandlers {
  canReopen: boolean;
  canApproveReopen: boolean;
  onReopen: (job: CompletedJob) => void;
  onReviewReopen: (job: CompletedJob) => void;
}

function buildColumns(h: ColumnHandlers): ResponsiveColumn<CompletedJob>[] {
  return [
    { key: 'vehicle', header: 'Vehicle', cell: (r) => <VehicleCell job={r} /> },
    // From xl only (the row's detail modal shows the job date and Detail #), so
    // the table fits its card at 1024px.
    { key: 'date', header: 'Job date · Detail #', cell: (r) => <JobCell job={r} />, hideOnMd: true, hideBelowXl: true },
    {
      key: 'customer',
      header: 'Customer',
      cell: (r) => (
        <div className="text-xs">
          <TruncCell text={r.company} className="max-w-[8rem] text-neutral-700" />
          <TruncCell text={r.jobPic ? `Job PIC: ${r.jobPic}` : null} className="max-w-[8rem] text-neutral-500" />
          {/* The CCR/SRT column only shows from xl. */}
          {r.pickUpBy && <TruncCell text={`CCR/SRT: ${r.pickUpBy}`} className="max-w-[8rem] text-neutral-500 xl:hidden" />}
        </div>
      ),
      hideOnMd: true,
    },
    { key: 'runner', header: 'CCR/SRT', cell: (r) => <TruncCell text={r.pickUpBy} className="max-w-[8rem] text-xs text-neutral-600" />, hideOnMd: true, hideBelowXl: true },
    { key: 'completed', header: 'Completed', cell: (r) => <CompletedCell job={r} /> },
    {
      key: 'actions',
      header: 'Actions',
      alignClass: 'text-right',
      cell: (r) => (
        <CompletedJobRowActions
          job={r}
          canReopen={h.canReopen}
          canApproveReopen={h.canApproveReopen}
          onReopen={h.onReopen}
          onReviewReopen={h.onReviewReopen}
        />
      ),
    },
  ];
}

// Pure row renderer — depends only on its argument + module-scope helpers, so
// it lives at module scope (rebuilding it each render would be wasted work).
const mobileCard = (r: CompletedJob) => (
  <div>
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <PlateCell plate={r.vehicleNumber} className="text-sm font-semibold" />
        <TruncCell text={r.company} className="mt-0.5 text-xs text-neutral-500" />
        <p className="mt-0.5 whitespace-nowrap text-xs tabular-nums text-neutral-500">{jobDateLabel(r.jobDate, r.timeSlot)}</p>
      </div>
      {r.claimApprovalStatus && <StatusBadge status={r.claimApprovalStatus} />}
    </div>
    <div className="mt-2 flex items-center justify-between">
      <span className="text-xs text-neutral-500">CCR/SRT: {r.pickUpBy ?? '—'}</span>
      {r.tripAllowanceTotal != null && (
        <span className="text-sm font-semibold tabular-nums text-neutral-900">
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
  const [filters, setFilters] = useState<JobCompletedFilterValues>(NO_FILTERS);
  const { q: search, from, to } = filters;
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

  const columns = buildColumns({
    canReopen,
    canApproveReopen,
    onReopen: setReopenJobTarget,
    onReviewReopen: (r) =>
      setReopenTarget({ id: r.id, vehicleNumber: r.vehicleNumber, reopenRequestedBy: r.reopenRequestedBy ?? null }),
  });
  const filtered = Boolean(search || from || to);

  return (
    <Page>
      <PageHeader
        title="Job Completed"
        description={`${total} record${total !== 1 ? 's' : ''} · Detailing jobs marked completed`}
        actions={
          <ExportButton
            items={[{ type: 'job-completed', label: 'All completed jobs' }]}
            disabled={!canExport}
            title={canExport ? undefined : 'Not permitted for your role'}
          />
        }
      />

      <JobCompletedFilters
        filters={filters}
        onChange={(next) => {
          setFilters(next);
          setPage(1);
        }}
      />

      <ResponsiveTable<CompletedJob>
        data={rows}
        columns={columns}
        rowKey={(r) => r.id}
        mobileCard={mobileCard}
        onRowClick={(r) => setDetailId(r.id)}
        loading={loading}
        emptyTitle="No completed jobs"
        emptyDescription={filtered ? 'Try a different search or date range.' : undefined}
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
    </Page>
  );
}
