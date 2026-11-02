'use client';

import { Fragment } from 'react';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import CustomerUpdateButton from './CustomerUpdateButton';
import { EditableReadyDate, EditableNextJob } from './EditableCells';
import { agingClass } from '../../_lib/agingClass';
import { durationDays, formatDuration, transitionsFor, type DisplayGroup, type WorkshopJob } from './workshopJobs';

/** Row-level callbacks shared by the desktop table and the mobile cards. */
export interface JobRowActions {
  onSearchVehicle: (vehicleNumber: string) => void;
  onUpdate: (id: string, payload: Record<string, unknown>) => void;
  onQuote: (job: WorkshopJob) => void;
  onHistory: (vehicleNumber: string) => void;
}

/** Column header shared by the skeleton table and the live table so a column
 *  change happens in exactly one place. */
export function JobsTableHead() {
  return (
    <thead>
      <tr className="border-b border-neutral-100">
        <th className="px-4 py-3 text-left label-th">Vehicle</th>
        <th className="px-4 py-3 text-left label-th">Workshop</th>
        <th className="px-4 py-3 text-left label-th">Type</th>
        <th className="px-4 py-3 text-left label-th">Status</th>
        <th className="px-4 py-3 text-left label-th">Duration</th>
        <th className="px-4 py-3 text-left label-th">Est. Ready</th>
        <th className="px-4 py-3 text-left label-th">Next Job</th>
        <th className="px-4 py-3 text-left label-th">Quote</th>
        <th className="px-4 py-3 text-left label-th min-w-[140px]">Actions</th>
      </tr>
    </thead>
  );
}

function JobRow({ job: j, actions }: { job: WorkshopJob; actions: JobRowActions }) {
  const days = durationDays(j);
  const ts = transitionsFor(j);
  return (
    <tr className="hover:bg-[var(--color-muted-bg)] transition-colors">
      <td className="px-4 py-3">
        <button
          type="button"
          title={`Show all jobs for ${j.vehicle.vehicleNumber}`}
          className="interactive cursor-pointer rounded font-semibold text-ink hover:text-[var(--status-warning-fg)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          onClick={() => actions.onSearchVehicle(j.vehicle.vehicleNumber)}
        >
          {j.vehicle.vehicleNumber}
        </button>
        <p className="text-xs text-neutral-400 truncate max-w-[160px]">{j.vehicle.model}</p>
      </td>
      <td className="px-4 py-3 text-neutral-600">{j.workshopName}</td>
      <td className="px-4 py-3"><StatusBadge tone="neutral" size="sm">{j.repairType.replace(/_/g, ' ')}</StatusBadge></td>
      <td className="px-4 py-3"><StatusBadge status={j.status} size="sm" /></td>
      <td className="px-4 py-3"><span className={`text-sm font-medium ${agingClass(days)}`} title={j.completedAt ? 'Check-in to completion' : 'Check-in to now'}>{formatDuration(days)}d</span></td>
      {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
      <td className="px-4 py-3 text-xs text-neutral-500" suppressHydrationWarning>
        <EditableReadyDate value={j.estimatedReadyAt} onSave={(iso) => actions.onUpdate(j.id, { estimatedReadyAt: iso })} />
      </td>
      <td className="px-4 py-3 text-xs text-neutral-500">
        <EditableNextJob value={j.nextWorkshopJob} onSave={(next) => actions.onUpdate(j.id, { nextWorkshopJob: next })} />
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-col items-start gap-1">
          <span className="text-xs font-medium text-neutral-700 tabular-nums">
            {j.quotationAmount ? `$${j.quotationAmount.toLocaleString()}` : '—'}
          </span>
          {j.quotationStatus && (
            <StatusBadge status={j.quotationStatus} size="sm" />
          )}
        </div>
      </td>
      <td className="px-4 py-3 min-w-[140px]"><div className="flex items-center gap-2">{ts.length > 0 && <Select aria-label={`Change status for workshop job ${j.vehicle.vehicleNumber}`} value="" onChange={(e) => { if (e.target.value) actions.onUpdate(j.id, { status: e.target.value }); }} options={[{ label: 'Action...', value: '' }, ...ts.map((t) => ({ label: t.label, value: t.value }))]} />}<Button variant="outline" size="sm" onClick={() => actions.onQuote(j)} aria-label={`View quotations for workshop job ${j.vehicle.vehicleNumber}`}>Quote</Button><Button variant="outline" size="sm" onClick={() => actions.onHistory(j.vehicle.vehicleNumber)} aria-label={`Workshop history for ${j.vehicle.vehicleNumber}`}>History</Button><CustomerUpdateButton job={j} /></div></td>
    </tr>
  );
}

/** Desktop table — neutral column headers and charcoal group bands.
 *  rt-scroll paints edge shadows when the table overflows;
 *  rt-sticky-last-auto pins the Actions column in the 900-1280px
 *  band so the status Select never scrolls out of reach. */
export default function WorkshopJobsTable({ groups, actions }: { groups: DisplayGroup[]; actions: JobRowActions }) {
  return (
    <div className="crm-list-table hidden md:block rt-scroll rt-sticky-last-auto">
      <table className="w-full text-sm">
        <JobsTableHead />
        <tbody className="divide-y divide-neutral-100">
          {groups.map((g) => (
            <Fragment key={g.key}>
              {g.label !== null && (
                <tr className="control-room-band bg-charcoal">
                  <td colSpan={9} className="px-4 py-2">
                    <span className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[var(--color-band-fg)]">{g.label}</span>
                      <span className="text-xs text-[var(--color-band-fg-muted)]">{g.items.length}</span>
                    </span>
                  </td>
                </tr>
              )}
              {g.items.map((j) => (
                <JobRow key={j.id} job={j} actions={actions} />
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
