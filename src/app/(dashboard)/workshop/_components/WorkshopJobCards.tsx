'use client';

import { fmtMoneyShort } from '@/lib/format/number';
import { Fragment } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { PlateCell, RowActions, TruncCell } from '@/components/ui/table';
import { EditableReadyDate, EditableNextJob } from './EditableCells';
import { agingClass } from '../../_lib/agingClass';
import { buildRowActions, type JobRowActions } from './jobRowActions';
import { durationDays, formatDurationDays, repairTypeLabel, type DisplayGroup, type WorkshopJob } from './workshopJobs';

function QuoteSummary({ job: j }: { job: WorkshopJob }) {
  if (!j.quotationAmount && !j.quotationStatus) return null;
  return (
    <span className="inline-flex flex-col items-start gap-1">
      {j.quotationAmount ? (
        <span className="font-medium text-neutral-700 tabular-nums">
          {fmtMoneyShort(j.quotationAmount)}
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
  const { primary, items } = buildRowActions(j, actions);
  return (
    <div className="px-4 py-3 space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            title={`Open job details for ${j.vehicle.vehicleNumber}`}
            className="interactive dashboard-touch cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
            onClick={() => actions.onOpen(j)}
          >
            <PlateCell plate={j.vehicle.vehicleNumber} className="font-semibold" />
          </button>
          <TruncCell text={j.vehicle.model} className="max-w-full text-xs text-neutral-500" />
        </div>
        <StatusBadge status={j.status} size="sm" className="shrink-0" />
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
        <TruncCell text={j.workshopName} className="max-w-[12rem]" />
        <span className="whitespace-nowrap">{repairTypeLabel(j.repairType)}</span>
        <span className={`font-medium tabular-nums ${agingClass(days)}`}>{formatDurationDays(days)}</span>
        <QuoteSummary job={j} />
        <span className="inline-flex items-center gap-1">Ready:<EditableReadyDate value={j.estimatedReadyAt} onSave={(iso) => actions.onUpdate(j.id, { estimatedReadyAt: iso })} /></span>
        <span className="inline-flex items-center gap-1">Next:<EditableNextJob value={j.nextWorkshopJob} onSave={(next) => actions.onUpdate(j.id, { nextWorkshopJob: next })} /></span>
      </div>
      <div className="pt-1">
        <RowActions primary={primary} items={items} ariaLabel={`Actions for ${j.vehicle.vehicleNumber}`} />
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
            <div className="group-band px-4 py-2 flex items-center gap-2">
              <span className="group-band-label">{g.label}</span>
              <span className="group-band-count">{g.total ?? g.items.length}</span>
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
