'use client';

import InlineEditCell from '@/components/ui/InlineEditCell';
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
        <div className="relative">
          <span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${statusColor}`}>
            {job.status.replace(/_/g, ' ')}
          </span>
          <select
            className="absolute inset-0 cursor-pointer opacity-0"
            value=""
            onChange={(e) => {
              if (e.target.value) {
                updateJob.mutate({ jobId: job.jobId, payload: { status: e.target.value } });
              }
            }}
          >
            <option value="" disabled>Change...</option>
            {STATUS_OPTIONS.filter((o) => o.value !== job.status).map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
