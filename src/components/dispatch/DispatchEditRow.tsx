'use client';

import InlineEditCell from '@/components/ui/InlineEditCell';
import StatusMenu from '@/components/ui/StatusMenu';
import { useJobUpdate } from '@/hooks/useJobMutation';

const STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-neutral-900 text-white',
  IN_PROGRESS: 'bg-sky-600 text-white',
  COMPLETED: 'bg-emerald-600 text-white',
  PENDING_QC: 'bg-amber-500 text-white',
  CANCELLED: 'bg-red-500 text-white',
};

const STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'PENDING_QC', label: 'Pending QC' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

interface DispatchEditRowProps {
  job: {
    jobId: string;
    window: string;
    job: string;
    vehicle: string;
    customer: string;
    owner: string;
    status: string;
  };
}

export default function DispatchEditRow({ job }: DispatchEditRowProps) {
  const updateJob = useJobUpdate();
  const statusColor = STATUS_COLORS[job.status] ?? 'bg-neutral-900 text-white';
  const otherOptions = STATUS_OPTIONS.filter((o) => o.value !== job.status);

  return (
    <div className="grid gap-4 px-6 py-4 md:grid-cols-[88px_1.2fr_1fr_120px]">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-neutral-400">Slot</p>
        <p className="mt-1 text-lg font-semibold text-charcoal">{job.window}</p>
      </div>
      <div>
        <p className="text-sm font-semibold text-charcoal">{job.job}</p>
        <p className="mt-1 text-sm text-neutral-500">{job.vehicle} • {job.customer}</p>
      </div>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-neutral-400">PIC</p>
        <div className="mt-1">
          <InlineEditCell
            mode="text"
            value={job.owner}
            placeholder="Assign..."
            onSave={(val) => updateJob.mutate({ jobId: job.jobId, payload: { coordinatorName: val } })}
            isLoading={updateJob.isPending}
          />
        </div>
      </div>
      <div className="flex items-start md:justify-end">
        <StatusMenu
          value={job.status}
          trigger={
            <span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${statusColor}`}>
              {job.status.replace(/_/g, ' ')}
            </span>
          }
          options={otherOptions}
          onSelect={(val) => updateJob.mutate({ jobId: job.jobId, payload: { status: val } })}
          isLoading={updateJob.isPending}
          ariaLabel={`Job status: ${job.status}. Click to change.`}
        />
      </div>
    </div>
  );
}
