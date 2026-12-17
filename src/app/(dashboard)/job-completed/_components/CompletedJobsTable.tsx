'use client';

import ResponsiveTable, { type ResponsiveColumn } from '@/components/ui/ResponsiveTable';
import StatusBadge from '@/components/ui/StatusBadge';
import { PlateCell, RefCell, TruncCell } from '@/components/ui/table';
import { formatCurrency } from '@/lib/utils';
import { fmtDateTime } from '@/lib/format/date';
import CompletedJobRowActions from './CompletedJobRowActions';
import { jobDateLabel } from './completedJobDetail.format';
import type { CompletedJob } from './completedJobList.types';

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
        <TruncCell interactive={false} text={r.company} className="mt-0.5 text-xs text-neutral-500" />
        <p className="mt-0.5 whitespace-nowrap text-xs tabular-nums text-neutral-500">{jobDateLabel(r.jobDate, r.timeSlot)}</p>
      </div>
      {r.claimApprovalStatus && <StatusBadge status={r.claimApprovalStatus} />}
    </div>
    <div className="mt-2 flex items-center justify-between">
      <span className="text-xs text-neutral-500">CCR/SRT: {r.pickUpBy ?? '—'}</span>
      {r.tripAllowanceTotal != null && (
        <span className="text-sm font-semibold tabular-nums text-ink">
          {formatCurrency(r.tripAllowanceTotal)}
        </span>
      )}
    </div>
  </div>
);

interface CompletedJobsTableProps extends ColumnHandlers {
  rows: CompletedJob[];
  resetKey: string;
  loading: boolean;
  filtered: boolean;
  onOpen: (job: CompletedJob) => void;
}

/** Completed jobs list: desktop table + mobile cards; a row opens the detail drawer. */
export default function CompletedJobsTable({ rows, resetKey, loading, filtered, onOpen, ...handlers }: CompletedJobsTableProps) {
  return (
    <ResponsiveTable<CompletedJob>
      data={rows}
      resetKey={resetKey}
      columns={buildColumns(handlers)}
      rowKey={(r) => r.id}
      mobileCard={mobileCard}
      onRowClick={onOpen}
      loading={loading}
      emptyTitle="No completed jobs"
      emptyDescription={filtered ? 'Try a different search or job date range.' : undefined}
      variant="list"
    />
  );
}
