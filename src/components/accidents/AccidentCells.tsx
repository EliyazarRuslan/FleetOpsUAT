'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { PlateCell } from '@/components/ui/table';
import { fmtDate } from '@/lib/format/date';
import { claimTypeTone } from '@/lib/accidentCases';
import type { AccidentRow } from './types';

/** Days-in-workshop beyond this renders in danger tone. */
const DAYS_IN_WS_DANGER = 30;

function Dash() {
  return <span className="text-neutral-300">—</span>;
}

export function ClaimCell({ row }: { row: AccidentRow }) {
  if (!row.claimType?.trim()) return <Dash />;
  return <StatusBadge tone={claimTypeTone(row.claimType)} size="sm">{row.claimType}</StatusBadge>;
}

function DaysInWs({ row }: { row: AccidentRow }) {
  if (row.daysInWs == null) return <Dash />;
  const danger = row.daysInWs > DAYS_IN_WS_DANGER;
  return (
    <span className={`whitespace-nowrap tabular-nums ${danger ? 'font-semibold text-[var(--color-danger)]' : 'text-neutral-600'}`}>
      {row.daysInWs}d{row.dateReturn ? ' · back' : ''}
    </span>
  );
}

/** Days in workshop; `withEstReady` stacks the est. ready date beneath it below xl, where its own column is hidden. */
export function DaysInWsCell({ row, withEstReady = false }: { row: AccidentRow; withEstReady?: boolean }) {
  if (!withEstReady || !row.estReadyDate) return <DaysInWs row={row} />;
  return (
    <>
      <DaysInWs row={row} />
      <span
        className={`mt-0.5 block whitespace-nowrap text-xs xl:hidden ${row.isOverdue ? 'font-semibold text-[var(--color-danger)]' : 'text-neutral-500'}`}
        title={row.isOverdue ? 'Past the estimated ready date' : undefined}
      >
        Ready {fmtDate(String(row.estReadyDate).slice(0, 10), '—')}
        {row.isOverdue && <span className="block">Overdue</span>}
      </span>
    </>
  );
}

export function EstReadyCell({ row }: { row: AccidentRow }) {
  if (!row.estReadyDate) return <Dash />;
  const label = fmtDate(String(row.estReadyDate).slice(0, 10), '—');
  if (row.isOverdue) {
    return (
      <span className="block whitespace-nowrap font-semibold text-[var(--color-danger)]" title="Past the estimated ready date">
        {label}
        <span className="block text-xs">Overdue</span>
      </span>
    );
  }
  return <span className="whitespace-nowrap text-neutral-600">{label}</span>;
}

/** Plate plus the vehicle model underneath when it adds information. */
export function VehicleCell({ row, expanded }: { row: AccidentRow; expanded: boolean }) {
  const model = row.vehicleModel?.trim();
  return (
    <>
      <span className="flex items-center gap-1.5">
        <svg
          className={`size-3 shrink-0 text-neutral-400 transition-transform ${expanded ? 'rotate-90' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
        <PlateCell plate={row.vehicleNo} />
      </span>
      {model && model !== row.vehicleNo && (
        <span className="block max-w-[8.5rem] truncate pl-[18px] text-xs text-neutral-500 xl:max-w-[9rem]" title={model}>
          {model}
        </span>
      )}
    </>
  );
}
