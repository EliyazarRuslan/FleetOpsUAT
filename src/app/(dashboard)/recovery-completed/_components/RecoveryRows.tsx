'use client';

import type { ReactNode } from 'react';
import RecoveryTermLabel from '@/components/recoveries/RecoveryTermLabel';
import VehicleOutcomeChip from '@/components/recoveries/VehicleOutcomeChip';
import { PLATE_COL, PlateCell, RefCell, RowOpenButton, TD, TH, TruncCell, rowClickProps } from '@/components/ui/table';
import { fmtDateTime } from '@/lib/format/date';
import { cn } from '@/lib/utils';
import { recoveryCrew } from '../_lib/format';
import type { CompletedRecovery } from '../_lib/types';

interface RowsProps {
  rows: readonly CompletedRecovery[];
  /** Job open in the drawer. */
  openId: string | null;
  onOpen: (id: string) => void;
}

// Workshop stacks under Job scope (one column fewer) so the table fits the
// card at 1280px without sideways scrolling. Below xl (1024px viewport) the
// job ref and SRT columns hide too: the SRT stacks under the company and the
// job ref is in the drawer.
const XL_COL = 'hidden xl:table-cell';
const HEADERS: readonly { key: string; label: ReactNode; className?: string }[] = [
  { key: 'vehicle', label: 'Vehicle' },
  { key: 'ref', label: 'Job ref', className: XL_COL },
  { key: 'company', label: 'Company' },
  { key: 'scope', label: 'Job scope · Outcome' },
  { key: 'srt', label: <RecoveryTermLabel term="SRT" />, className: XL_COL },
  { key: 'completed', label: 'Completed' },
];

/** Mobile: one card per job; the card opens the job drawer. */
export function RecoveryCards({ rows, openId, onOpen }: RowsProps) {
  return (
    <div className="card divide-y divide-neutral-100 md:hidden">
      {rows.map((r) => (
        <div key={r.id} className="px-4 py-3">
          <button
            type="button"
            aria-haspopup="dialog"
            aria-current={openId === r.id || undefined}
            aria-label={`Open details for ${r.vehicle_number || 'job'}`}
            onClick={() => onOpen(r.id)}
            className="interactive dashboard-touch block w-full cursor-pointer rounded text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <span className="flex items-baseline justify-between gap-2">
              <PlateCell plate={r.vehicle_number} className="font-semibold" />
              <RefCell value={r.detail_id ?? ''} className="text-xs text-neutral-500" />
            </span>
            <span className="mt-0.5 block text-xs text-neutral-500">
              {[r.company, recoveryCrew(r), fmtDateTime(r.completed_at)].filter((v) => v && v !== '—').join(' · ')}
            </span>
            <VehicleOutcomeChip outcome={r.vehicle_outcome} className="mt-1" />
          </button>
        </div>
      ))}
    </div>
  );
}

function RecoveryRow({ row: r, selected, onOpen }: { row: CompletedRecovery; selected: boolean; onOpen: () => void }) {
  const crew = recoveryCrew(r);
  return (
    <tr {...rowClickProps(onOpen)} aria-current={selected || undefined} className={cn('cursor-pointer hover:bg-neutral-50', selected ? 'bg-[var(--status-warning-bg)]' : 'bg-surface-raised')}>
      <td className={cn(TD, PLATE_COL)}>
        <RowOpenButton onOpen={onOpen} label={r.vehicle_number || 'job'}>
          <PlateCell plate={r.vehicle_number} className="font-semibold" />
        </RowOpenButton>
        {r.vehicle_model && <TruncCell text={r.vehicle_model} className="max-w-[8rem] text-xs text-neutral-500" />}
      </td>
      <td className={cn(TD, XL_COL, 'text-neutral-500')}><RefCell value={r.detail_id} /></td>
      <td className={cn(TD, 'text-neutral-600')}>
        <TruncCell text={r.company} className="max-w-[10rem]" />
        {crew !== '—' && <TruncCell text={`SRT: ${crew}`} className="max-w-[10rem] text-xs text-neutral-500 xl:hidden" />}
      </td>
      <td className={cn(TD, 'text-neutral-600')}>
        <TruncCell text={r.job_scope || r.case_summary} className="max-w-[12rem]" />
        {r.vehicle_outcome
          ? <VehicleOutcomeChip outcome={r.vehicle_outcome} className="max-w-[14rem]" />
          : r.send_to_workshop && <TruncCell text={`Workshop: ${r.send_to_workshop}`} className="max-w-[12rem] text-xs text-neutral-500" />}
      </td>
      <td className={cn(TD, XL_COL, 'whitespace-nowrap text-neutral-600')}>{crew}</td>
      <td className={cn(TD, 'whitespace-nowrap tabular-nums text-neutral-600')}>{fmtDateTime(r.completed_at, '—')}</td>
    </tr>
  );
}

/** Desktop: the list table; a row opens the job drawer. */
export function RecoveryTable({ rows, openId, onOpen }: RowsProps) {
  return (
    <div className="crm-list-table hidden overflow-x-auto md:block">
      <table className="w-full text-sm">
        <thead>
          <tr>
            {HEADERS.map((h) => <th key={h.key} scope="col" className={cn(TH, h.className)}>{h.label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {rows.map((r) => <RecoveryRow key={r.id} row={r} selected={openId === r.id} onOpen={() => onOpen(r.id)} />)}
        </tbody>
      </table>
    </div>
  );
}
