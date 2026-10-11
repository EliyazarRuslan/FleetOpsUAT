'use client';

import { rowToggleProps } from '@/components/ui/table/rowToggle';
import { Fragment } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { RowActions, TruncCell } from '@/components/ui/table';
import { fmtDate, fmtTime } from '@/lib/format/date';
import type { ReturnedJob, SendTarget } from '../../_lib/types';
import { SLOT_META } from '../../_lib/constants';
import { isReturnVehicleScope, normalizeWorkshopScopes, visitDotState, type WorkshopScopePair } from '../../_lib/workshopScopes';
import { rtrDayNumber } from '../../_lib/returnVehicles';
import JobDetailExpanded from '../JobDetailExpanded';
import { ScopeCell, WorkshopCell } from '../slot-table/PairCells';
import { RETURN_COL } from './returnColumns';

const RETURN_TABLE_COLS = 10;

const TD = 'px-3 py-2.5 align-top';
const stop = (e: React.MouseEvent) => e.stopPropagation();

function Dot({ on, onLabel, offLabel, onTone }: { on: boolean; onLabel: string; offLabel: string; onTone: string }) {
  const label = on ? onLabel : offLabel;
  return <span role="img" aria-label={label} title={label} className={`size-1.5 shrink-0 rounded-full ${on ? onTone : 'bg-neutral-300'}`} />;
}

/** Started → completed dots for the "Returning of Vehicle" visit. */
function VisitDots({ pair }: { pair: WorkshopScopePair }) {
  const { started, completed } = visitDotState(pair);
  return (
    <span className="flex shrink-0 items-center gap-1">
      <Dot on={started} onLabel="Started" offLabel="Not started" onTone="bg-[var(--color-primary)]" />
      <Dot on={completed} onLabel="Completed" offLabel="Not completed" onTone="bg-[var(--color-success)]" />
    </span>
  );
}

function CcrCell({ job }: { job: ReturnedJob }) {
  const pairs = normalizeWorkshopScopes(job.workshopScopes);
  if (pairs.length === 0) return <span className="text-neutral-300">—</span>;
  return (
    <div className="space-y-0.5">
      {pairs.map((p, pi) => (
        // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array
        <div key={pi} className="flex max-w-[12rem] items-center gap-1.5 leading-tight" title={p.ccr?.trim() || undefined}>
          {isReturnVehicleScope(p.scope) && <VisitDots pair={p} />}
          <span className="truncate text-neutral-700">{p.ccr?.trim() || '—'}</span>
        </div>
      ))}
    </div>
  );
}

function VehicleCell({ job, expanded }: { job: ReturnedJob; expanded: boolean }) {
  const day = rtrDayNumber(job.readyReturnAt);
  return (
    <span className="flex items-start gap-1.5">
      <svg className={`mt-1 size-3 shrink-0 text-neutral-400 transition-transform ${expanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
      <span className="min-w-0 leading-tight">
        <span className="block whitespace-nowrap text-sm font-medium tabular-nums text-charcoal">{job.vehicleNumber || '—'}</span>
        {job.vehicleModel && <TruncCell text={job.vehicleModel} className="max-w-[9rem] text-xs text-neutral-500" />}
        {day != null && (
          // Red from Day 4 — pending return >3 days (mirrors the RTR_AGED SLA rule).
          <span className="mt-1 inline-block" title={`Ready to Return since ${fmtDate(job.readyReturnAt)} — removed from this list after 60 days`}>
            <StatusBadge tone={day >= 4 ? 'danger' : 'neutral'} size="sm">Day {day}</StatusBadge>
          </span>
        )}
      </span>
    </span>
  );
}

interface ReturnJobRowProps {
  job: ReturnedJob;
  date: string;
  expanded: boolean;
  onToggle: () => void;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
}

/** One Ready-to-Return row plus its expanded job-detail panel. */
export default function ReturnJobRow({ job: j, date, expanded, onToggle, handleSave, setSendTarget }: ReturnJobRowProps) {
  const slotKey = j.timeSlot || '0930';
  const slotLabel = SLOT_META.find((m) => m.key === slotKey)?.label ?? slotKey;
  return (
    <Fragment>
      <tr className={`cursor-pointer text-sm transition-colors ${expanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/50'}`} {...rowToggleProps(expanded, onToggle)}>
        <td className={`${TD} min-w-[7.5rem]`}><VehicleCell job={j} expanded={expanded} /></td>
        <td className={`${TD} text-neutral-600`}><TruncCell text={j.company} className="max-w-[9rem] xl:max-w-[11rem]" /></td>
        <td className={`${TD} ${RETURN_COL.wide} text-neutral-600`}><WorkshopCell job={j} /></td>
        <td className={`${TD} ${RETURN_COL.scope} text-neutral-600`}><ScopeCell job={j} /></td>
        <td className={`${TD} ${RETURN_COL.ccr}`}><CcrCell job={j} /></td>
        <td className={`${TD} whitespace-nowrap tabular-nums text-neutral-500`}>{j.timeSlot || '—'}</td>
        <td className={TD}>
          <StatusBadge status={j.status === 'COMPLETED' ? 'COMPLETED' : 'READY_RETURN'} size="sm" />
          {j.completedBy && <TruncCell text={`By ${j.completedBy}`} className="mt-0.5 max-w-[8rem] text-xs text-neutral-500 2xl:hidden" />}
        </td>
        <td className={`${TD} ${RETURN_COL.wide} text-neutral-600`}><TruncCell text={j.completedBy} className="max-w-[9rem]" /></td>
        <td className={`${TD} whitespace-nowrap tabular-nums text-neutral-500`}>{fmtTime(j.completedAt, '—')}</td>
        <td className={`${TD} text-right`} onClick={stop}>
          <RowActions
            ariaLabel={`Actions for ${j.vehicleNumber ?? 'job'}`}
            primary={{ label: 'Reopen', onClick: () => handleSave(j.id, 'status', 'PENDING') }}
          />
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={RETURN_TABLE_COLS} className="p-0" onClick={stop}>
            <JobDetailExpanded job={j} date={date} slotKey={slotKey} slotLabel={slotLabel} handleSave={handleSave} setSendTarget={setSendTarget} />
          </td>
        </tr>
      )}
    </Fragment>
  );
}
