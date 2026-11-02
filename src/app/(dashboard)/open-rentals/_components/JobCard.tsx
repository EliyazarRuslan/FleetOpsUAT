'use client';

import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import { formatDate } from '@/lib/utils';
import { TAB_LABELS } from './labels';

export interface OpenRentalJob {
  id: string;
  jobType: string;
  status: string;
  priority: string;
  title: string;
  driverType: string | null;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  branchCode: string | null;
  coordinatorName: string | null;
  assignedSalesExecId: number | null;
  openRentalAcceptedAt: string | null;
  createdAt: string;
  sourceVehicle: { vehicleNumber: string; model: string | null } | null;
  replacementVehicle: { vehicleNumber: string; model: string | null } | null;
}

export type OpenRentalTab = 'unassigned' | 'awaiting' | 'accepted';

interface JobListProps {
  tab: OpenRentalTab;
  jobs: OpenRentalJob[];
  me: { id: number; role: string } | null;
  isCce: boolean;
  isElevated: boolean;
  onAssign: (job: OpenRentalJob) => void;
  onAccept: (job: OpenRentalJob) => void;
  onCheckOut: (job: OpenRentalJob) => void;
  onCloseRental: (job: OpenRentalJob) => void;
  accepting: boolean;
  /** Access Control v2 action gate — defaults to allow when omitted. */
  canDo?: (action: string) => boolean;
}

function formatTime(iso: string | null): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-SG', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' });
  } catch {
    return iso;
  }
}

export default function JobList({ tab, jobs, me, isCce, isElevated, onAssign, onAccept, onCheckOut, onCloseRental, accepting, canDo = () => true }: JobListProps) {
  if (jobs.length === 0) {
    const emptyMsg = tab === 'unassigned'
      ? 'No open rental handoffs are waiting for a sales exec.'
      : tab === 'awaiting'
        ? 'No assigned open rentals are pending acceptance.'
        : 'No accepted open rentals at the moment.';
    return <EmptyState title={`No ${TAB_LABELS[tab].toLowerCase()} jobs`} description={emptyMsg} />;
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {jobs.map((j) => (
        <JobCard
          key={j.id}
          job={j}
          tab={tab}
          me={me}
          isCce={isCce}
          isElevated={isElevated}
          onAssign={onAssign}
          onAccept={onAccept}
          onCheckOut={onCheckOut}
          onCloseRental={onCloseRental}
          accepting={accepting}
          canDo={canDo}
        />
      ))}
    </div>
  );
}

interface JobCardProps {
  job: OpenRentalJob;
  tab: OpenRentalTab;
  me: { id: number; role: string } | null;
  isCce: boolean;
  isElevated: boolean;
  onAssign: (job: OpenRentalJob) => void;
  onAccept: (job: OpenRentalJob) => void;
  onCheckOut: (job: OpenRentalJob) => void;
  onCloseRental: (job: OpenRentalJob) => void;
  accepting: boolean;
  canDo: (action: string) => boolean;
}

interface JobCardFlags {
  vehicle: string;
  model: string | null | undefined;
  replacement: string | undefined;
  isMine: boolean;
  canAccept: boolean;
  canAssign: boolean;
  canCheckOut: boolean;
  canCloseRental: boolean;
  urgent: boolean;
}

/** Derived display values + action gates for one card (pure; no hooks). */
function jobCardFlags({ job, tab, me, isCce, isElevated, canDo }: Pick<JobCardProps, 'job' | 'tab' | 'me' | 'isCce' | 'isElevated' | 'canDo'>): JobCardFlags {
  const isMine = me ? job.assignedSalesExecId === me.id : false;
  const hasVehicle = Boolean(job.sourceVehicle?.vehicleNumber);
  // Once a handoff is accepted the sales exec (or an elevated viewer) can record
  // the customer check-out for the vehicle.
  const canCheckOut = tab === 'accepted' && hasVehicle && (isMine || isElevated || isCce) && canDo('check-out');
  return {
    vehicle: job.sourceVehicle?.vehicleNumber || '—',
    model: job.sourceVehicle?.model,
    replacement: job.replacementVehicle?.vehicleNumber,
    isMine,
    canAccept: (isMine || isElevated) && tab === 'awaiting' && canDo('accept'),
    canAssign: isCce && tab === 'unassigned' && canDo('assign-sales'),
    canCheckOut,
    canCloseRental: canCheckOut,
    urgent: job.priority === 'URGENT',
  };
}

function JobCard(props: JobCardProps) {
  const { job, tab, onAssign, onAccept, onCheckOut, onCloseRental, accepting } = props;
  const flags = jobCardFlags(props);
  const { urgent } = flags;

  return (
    <div className={`card p-5 ${urgent ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/20' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-base font-semibold text-ink truncate">{job.title}</span>
            <StatusBadge status={job.status} size="sm" />
            {urgent && <StatusBadge tone="danger" size="sm">Urgent</StatusBadge>}
            {tab === 'accepted' && <StatusBadge tone="success" size="sm">Accepted</StatusBadge>}
          </div>
          <JobCardDetails job={job} tab={tab} flags={flags} />
        </div>
      </div>

      <JobCardActions
        job={job}
        tab={tab}
        flags={flags}
        onAssign={onAssign}
        onAccept={onAccept}
        onCheckOut={onCheckOut}
        onCloseRental={onCloseRental}
        accepting={accepting}
      />
    </div>
  );
}

function JobCardDetails({ job, tab, flags }: { job: OpenRentalJob; tab: OpenRentalTab; flags: JobCardFlags }) {
  const { vehicle, model, replacement, isMine } = flags;
  return (
    <>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500">
        <span><span className="font-semibold text-ink">Vehicle:</span> {vehicle}{model ? ` · ${model}` : ''}</span>
        {replacement && <span><span className="font-semibold">Replacement:</span> {replacement}</span>}
        {job.branchCode && <span><span className="font-semibold">Branch:</span> {job.branchCode}</span>}
        {job.coordinatorName && <span><span className="font-semibold">Customer:</span> {job.coordinatorName}</span>}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500">
        <span>Start: {formatTime(job.scheduledStartAt)}</span>
        <span>End: {formatTime(job.scheduledEndAt)}</span>
        <span>Created: {formatDate(job.createdAt)}</span>
      </div>
      {tab !== 'unassigned' && job.assignedSalesExecId != null && (
        <p className="mt-2 text-xs text-neutral-600">
          Assigned to user <span className="font-mono font-semibold">#{job.assignedSalesExecId}</span>
          {isMine && <span className="ml-1 text-primary-accessible font-medium">(you)</span>}
        </p>
      )}
      {tab === 'accepted' && job.openRentalAcceptedAt && (
        <p className="mt-1 text-xs text-[var(--status-success-fg)]">Accepted {formatTime(job.openRentalAcceptedAt)}</p>
      )}
    </>
  );
}

type JobCardActionsProps = Pick<JobCardProps, 'job' | 'tab' | 'onAssign' | 'onAccept' | 'onCheckOut' | 'onCloseRental' | 'accepting'> & { flags: JobCardFlags };

function JobCardActions({ job, tab, flags, onAssign, onAccept, onCheckOut, onCloseRental, accepting }: JobCardActionsProps) {
  const { canAssign, canAccept, canCheckOut, canCloseRental } = flags;
  return (
    <div className="mt-4 flex flex-wrap gap-2 border-t border-neutral-100 pt-3">
      {canAssign && (
        <Button size="sm" onClick={() => onAssign(job)}>
          Assign Sales Exec
        </Button>
      )}
      {canAccept && (
        <Button size="sm" onClick={() => onAccept(job)} loading={accepting}>
          Accept
        </Button>
      )}
      {canCheckOut && (
        <Button size="sm" onClick={() => onCheckOut(job)}>
          Check Out
        </Button>
      )}
      {canCloseRental && (
        <Button size="sm" variant="outline" onClick={() => onCloseRental(job)}>
          Close Rental
        </Button>
      )}
      {!canAssign && !canAccept && tab !== 'accepted' && (
        <span className="text-xs text-neutral-400">
          {tab === 'awaiting'
            ? 'Waiting on assigned sales exec to accept.'
            : 'No actions available.'}
        </span>
      )}
    </div>
  );
}
