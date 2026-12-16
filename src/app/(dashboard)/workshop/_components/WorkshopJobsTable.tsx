'use client';

import { fmtMoneyShort } from '@/lib/format/number';
import { Fragment } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { PlateCell, RowActions, TruncCell, ACTIONS_COL, PLATE_COL, TD, TH } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { EditableReadyDate, EditableNextJob } from './EditableCells';
import { agingClass } from '../../_lib/agingClass';
import { buildRowActions, type JobRowActions } from './jobRowActions';
import { BELOW_WIDE, WORKSHOP_COLUMNS, workshopColumnLayout, type WorkshopColumn, type WorkshopColumnKey } from './workshopColumns';
import { durationDays, formatDurationDays, repairTypeLabel, type DisplayGroup, type WorkshopJob } from './workshopJobs';

interface CellProps {
  job: WorkshopJob;
  actions: JobRowActions;
  /** Next job stacks under Est. ready below 2xl (see workshopColumnLayout). */
  stackNext?: boolean;
}

const HEAD_CLASS: Partial<Record<WorkshopColumnKey, string>> = {
  vehicle: PLATE_COL,
  actions: ACTIONS_COL,
};

/** Column header shared by the skeleton table and the live table so a column
 *  change happens in exactly one place. `responsive` applies the width tiers
 *  (the skeleton keeps all nine columns to match its nine placeholder cells). */
export function JobsTableHead({ columns = WORKSHOP_COLUMNS, responsive = false }: { columns?: WorkshopColumn[]; responsive?: boolean }) {
  return (
    <thead>
      <tr className="border-b border-neutral-100">
        {columns.map((c) => (
          <th key={c.key} scope="col" className={cn(TH, HEAD_CLASS[c.key], responsive && c.className)}>
            {c.key === 'actions' ? <span className="sr-only">{c.label}</span> : c.label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function VehicleCell({ job: j, actions }: CellProps) {
  return (
    <>
      <button
        type="button"
        title={`Open job details for ${j.vehicle.vehicleNumber}`}
        className="interactive touch-hit cursor-pointer rounded hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        onClick={() => actions.onOpen(j)}
      >
        <PlateCell plate={j.vehicle.vehicleNumber} className="font-semibold" />
      </button>
      <TruncCell text={j.vehicle.model} className="max-w-[7rem] text-xs text-neutral-500 xl:max-w-[8rem] 2xl:max-w-[10rem]" />
    </>
  );
}

function DurationCell({ job: j }: CellProps) {
  const days = durationDays(j);
  return (
    <span className={`whitespace-nowrap font-medium tabular-nums ${agingClass(days)}`} title={j.completedAt ? 'Check-in to completion' : 'Check-in to now'}>
      {formatDurationDays(days)}
    </span>
  );
}

function QuoteCell({ job: j }: CellProps) {
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="whitespace-nowrap text-xs font-medium tabular-nums text-neutral-700">
        {j.quotationAmount ? fmtMoneyShort(j.quotationAmount) : '—'}
      </span>
      {j.quotationStatus && <StatusBadge status={j.quotationStatus} size="sm" />}
    </div>
  );
}

function ActionsCell({ job: j, actions }: CellProps) {
  const { primary, items } = buildRowActions(j, actions);
  return <RowActions primary={primary} items={items} ariaLabel={`Actions for ${j.vehicle.vehicleNumber}`} />;
}

function WorkshopCell({ job }: CellProps) {
  return (
    <>
      <TruncCell text={job.workshopName} className="max-w-[6.5rem] text-neutral-600 xl:max-w-[10rem] 2xl:max-w-[11rem]" />
      <span className={`${BELOW_WIDE} block whitespace-nowrap text-xs text-neutral-500`}>{repairTypeLabel(job.repairType)}</span>
    </>
  );
}

function StatusCell(props: CellProps) {
  return (
    <>
      <StatusBadge status={props.job.status} size="sm" />
      <span className={`${BELOW_WIDE} mt-0.5 block text-xs`}><DurationCell {...props} /></span>
    </>
  );
}

function NextJobEditor({ job, actions }: CellProps) {
  // Narrower below xl so the stacked Next line keeps the 1024px table inside its card.
  return (
    <EditableNextJob
      value={job.nextWorkshopJob}
      onSave={(next) => actions.onUpdate(job.id, { nextWorkshopJob: next })}
      truncateClass="max-w-[6rem] xl:max-w-[10rem]"
    />
  );
}

function ReadyCell(props: CellProps) {
  const { job, actions, stackNext } = props;
  return (
    <>
      <EditableReadyDate value={job.estimatedReadyAt} onSave={(iso) => actions.onUpdate(job.id, { estimatedReadyAt: iso })} />
      {stackNext && job.nextWorkshopJob && (
        <span className={`${BELOW_WIDE} mt-0.5 flex items-baseline gap-1 whitespace-normal`}>
          <span className="text-neutral-500">Next:</span>
          <NextJobEditor {...props} />
        </span>
      )}
    </>
  );
}

const CELLS: Record<WorkshopColumnKey, (props: CellProps) => React.ReactNode> = {
  vehicle: VehicleCell,
  workshop: WorkshopCell,
  type: ({ job }) => <span className="whitespace-nowrap text-neutral-600">{repairTypeLabel(job.repairType)}</span>,
  status: StatusCell,
  duration: DurationCell,
  ready: ReadyCell,
  next: NextJobEditor,
  quote: QuoteCell,
  actions: ActionsCell,
};

const CELL_CLASS: Partial<Record<WorkshopColumnKey, string>> = {
  vehicle: PLATE_COL,
  status: 'whitespace-nowrap',
  ready: 'whitespace-nowrap text-xs text-neutral-500',
  next: 'text-xs text-neutral-500',
  actions: ACTIONS_COL,
};

function JobRow({ job, actions, stackNext, columns }: CellProps & { columns: WorkshopColumn[] }) {
  return (
    <tr className="hover:bg-[var(--color-muted-bg)] transition-colors">
      {columns.map((c) => {
        const Cell = CELLS[c.key];
        return (
          <td key={c.key} className={cn(TD, CELL_CLASS[c.key], c.className)}>
            <Cell job={job} actions={actions} stackNext={stackNext} />
          </td>
        );
      })}
    </tr>
  );
}

/** Desktop table — light header, light group bands, columns that are empty
 *  for every row on the page are hidden. */
export default function WorkshopJobsTable({ groups, actions }: { groups: DisplayGroup[]; actions: JobRowActions }) {
  const { columns, stackNext } = workshopColumnLayout(groups.flatMap((g) => g.items));
  return (
    <div className="crm-list-table hidden md:block rt-scroll">
      <table className="w-full text-sm">
        <JobsTableHead columns={columns} responsive />
        <tbody className="divide-y divide-neutral-100">
          {groups.map((g) => (
            <Fragment key={g.key}>
              {g.label !== null && (
                <tr className="group-band">
                  <td colSpan={columns.length} className="px-3 py-2">
                    <span className="flex items-center gap-2">
                      <span className="group-band-label">{g.label}</span>
                      <span className="group-band-count">{g.total ?? g.items.length}</span>
                    </span>
                  </td>
                </tr>
              )}
              {g.items.map((j) => (
                <JobRow key={j.id} job={j} actions={actions} stackNext={stackNext} columns={columns} />
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
