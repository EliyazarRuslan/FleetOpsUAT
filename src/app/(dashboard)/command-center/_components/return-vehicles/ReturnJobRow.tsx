'use client';

import { Fragment } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { RowActions, RowExpandButton, TruncCell, rowClickProps } from '@/components/ui/table';
import { fmtDate, fmtTime } from '@/lib/format/date';
import type { ReturnedJob, SendTarget } from '../../_lib/types';
import { SLOT_META } from '../../_lib/constants';
import { isReturnVehicleScope, normalizeWorkshopScopes, visitDotState, type WorkshopScopePair } from '../../_lib/workshopScopes';
import { rtrDayNumber } from '../../_lib/returnVehicles';
import JobDetailExpanded from '../JobDetailExpanded';
import { ScopeCell, WorkshopCell } from '../slot-table/PairCells';
import JobStatusPill from '../slot-table/JobStatusPill';
import { EXPANDED_ROW } from '../../_lib/slotRow';
import { RETURN_COL } from './returnColumns';
import type { RowGrip } from '../run-order/withGrip';

/** Columns incl. actions, plus the leading run-order column when shown. */
const returnTableCols = (withRunOrder: boolean) => 10 + (withRunOrder ? 1 : 0);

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
  if (pairs.length === 0) return <span className="text-neutral-500">—</span>;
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

function VehicleCell({ job, expanded, onToggle }: { job: ReturnedJob; expanded: boolean; onToggle: () => void }) {
  const day = rtrDayNumber(job.readyReturnAt);
  return (
    <span className="block leading-tight">
      <RowExpandButton expanded={expanded} onToggle={onToggle} label={job.vehicleNumber || 'job'}>
        <span className="whitespace-nowrap text-sm font-medium tabular-nums text-ink">{job.vehicleNumber || '—'}</span>
      </RowExpandButton>
      <span className="block min-w-0 pl-[18px]">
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
  /** Run-order grip cell and the row's drag preview. */
  reorder?: RowGrip;
}

/** One Ready-to-Return row plus its expanded job-detail panel. */
export default function ReturnJobRow({ job: j, date, expanded, onToggle, handleSave, setSendTarget, reorder }: ReturnJobRowProps) {
  const slotKey = j.timeSlot || '0930';
  const slotLabel = SLOT_META.find((m) => m.key === slotKey)?.label ?? slotKey;
  // The open detail row moves with its job while it is dragged.
  const unit = reorder ? { 'data-reorder-unit': j.id, style: reorder.row.style } : {};
  return (
    <Fragment>
      <tr
        {...unit}
        className={`cursor-pointer text-sm transition-colors ${expanded ? EXPANDED_ROW : 'hover:bg-neutral-50/50'} ${reorder?.row.motionClass ?? ''} ${reorder?.row.liftClass ?? ''}`}
        {...rowClickProps(onToggle)}
      >
        {reorder && <td className="w-10 py-1.5 pl-2 pr-0 align-top" onClick={stop}>{reorder.grip}</td>}
        <td className={`${TD} min-w-[7.5rem]`}><VehicleCell job={j} expanded={expanded} onToggle={onToggle} /></td>
        <td className={`${TD} text-neutral-600`}><TruncCell text={j.company} className="max-w-[9rem] xl:max-w-[11rem]" /></td>
        <td className={`${TD} ${RETURN_COL.wide} text-neutral-600`}><WorkshopCell job={j} /></td>
        <td className={`${TD} ${RETURN_COL.scope} text-neutral-600`}><ScopeCell job={j} /></td>
        <td className={`${TD} ${RETURN_COL.ccr}`}><CcrCell job={j} /></td>
        <td className={`${TD} whitespace-nowrap tabular-nums text-neutral-500`}>{j.timeSlot || '—'}</td>
        <td className={TD}>
          <JobStatusPill status={j.status === 'COMPLETED' ? 'COMPLETED' : 'READY_RETURN'} />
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
        <tr {...unit} className={reorder?.row.motionClass}>
          <td colSpan={returnTableCols(Boolean(reorder))} className="p-0" onClick={stop}>
            <JobDetailExpanded job={j} date={date} slotKey={slotKey} slotLabel={slotLabel} handleSave={handleSave} setSendTarget={setSendTarget} />
          </td>
        </tr>
      )}
    </Fragment>
  );
}
