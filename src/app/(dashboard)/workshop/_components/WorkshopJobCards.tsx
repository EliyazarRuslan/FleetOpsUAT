'use client';

import { Fragment } from 'react';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { EditableReadyDate, EditableNextJob } from './EditableCells';
import { agingClass } from '../../_lib/agingClass';
import { durationDays, formatDuration, transitionsFor, type DisplayGroup, type WorkshopJob } from './workshopJobs';
import type { JobRowActions } from './WorkshopJobsTable';

function QuoteSummary({ job: j }: { job: WorkshopJob }) {
  if (!j.quotationAmount && !j.quotationStatus) return null;
  return (
    <span className="inline-flex flex-col items-start gap-1">
      {j.quotationAmount ? (
        <span className="font-medium text-neutral-700 tabular-nums">
          ${j.quotationAmount.toLocaleString()}
        </span>
      ) : null}
      {j.quotationStatus ? (
        <StatusBadge status={j.quotationStatus} size="sm" />
      ) : null}
    </span>
  );
}

function JobCard({ job: j, actions }: { job: WorkshopJob; actions: JobRowActions }) {
  const days = durationDays(j);
  return (
    <div className="px-4 py-3 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            title={`Show all jobs for ${j.vehicle.vehicleNumber}`}
            className="interactive cursor-pointer rounded font-semibold text-ink hover:text-[var(--status-warning-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            onClick={() => actions.onSearchVehicle(j.vehicle.vehicleNumber)}
          >
            {j.vehicle.vehicleNumber}
          </button>
          <p className="text-xs text-neutral-500 truncate">{j.vehicle.model}</p>
        </div>
        <StatusBadge status={j.status} size="sm" className="shrink-0" />
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
        <span>{j.workshopName}</span>
        <StatusBadge tone="neutral" size="sm">{j.repairType.replace(/_/g, ' ')}</StatusBadge>
        <span className={`font-medium ${agingClass(days)}`}>{formatDuration(days)}d</span>
        <QuoteSummary job={j} />
        <span className="inline-flex items-center gap-1">Ready:<EditableReadyDate value={j.estimatedReadyAt} onSave={(iso) => actions.onUpdate(j.id, { estimatedReadyAt: iso })} /></span>
        <span className="inline-flex items-center gap-1">Next:<EditableNextJob value={j.nextWorkshopJob} onSave={(next) => actions.onUpdate(j.id, { nextWorkshopJob: next })} /></span>
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        {transitionsFor(j).map((t) => (
          <Button
            key={t.value}
            variant="outline"
            size="sm"
            onClick={() => actions.onUpdate(j.id, { status: t.value })}
            aria-label={`${t.label} for workshop job ${j.vehicle.vehicleNumber}`}
          >
            {t.label}
          </Button>
        ))}
        <Button
          variant="outline"
          size="sm"
          onClick={() => actions.onQuote(j)}
          aria-label={`View quotations for workshop job ${j.vehicle.vehicleNumber}`}
        >
          Quote
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => actions.onHistory(j.vehicle.vehicleNumber)}
          aria-label={`Workshop history for ${j.vehicle.vehicleNumber}`}
        >
          History
        </Button>
      </div>
    </div>
  );
}

/** Mobile cards (md:hidden), grouped with the same section bands as the table. */
export default function WorkshopJobCards({ groups, actions }: { groups: DisplayGroup[]; actions: JobRowActions }) {
  return (
    <div className="md:hidden divide-y divide-neutral-100">
      {groups.map((g) => (
        <Fragment key={g.key}>
          {g.label !== null && (
            <div className="control-room-band bg-charcoal px-4 py-2 flex items-center gap-2">
              <span className="text-xs font-bold text-[var(--color-band-fg)]">{g.label}</span>
              <span className="text-xs text-[var(--color-band-fg-muted)]">{g.items.length}</span>
            </div>
          )}
          {g.items.map((j) => (
            <JobCard key={j.id} job={j} actions={actions} />
          ))}
        </Fragment>
      ))}
    </div>
  );
}
