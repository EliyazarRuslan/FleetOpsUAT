'use client';

import { Fragment } from 'react';
import { PLATE_COL, PlateCell, RefCell, TD, TH, TruncCell } from '@/components/ui/table';
import { activateOnKey } from '@/lib/a11y';
import { fmtDateTime } from '@/lib/format/date';
import { cn } from '@/lib/utils';
import { recoveryCrew } from '../_lib/format';
import type { CompletedRecovery } from '../_lib/types';
import ExpandedDetail from './ExpandedDetail';

interface RowsProps {
  rows: readonly CompletedRecovery[];
  expandedId: string | null;
  onToggle: (id: string) => void;
  onReopen: (id: string) => void;
  reopening: boolean;
}

// Workshop stacks under Job scope (one column fewer) so the table fits the
// card at 1280px without sideways scrolling. Below xl (1024px viewport) the
// job ref and SRT/CCR columns hide too: the crew stacks under the company and
// the job ref heads the expanded row's progress panel.
const XL_COL = 'hidden xl:table-cell';
const HEADERS: readonly { label: string; className?: string }[] = [
  { label: 'Vehicle' },
  { label: 'Job ref', className: XL_COL },
  { label: 'Company' },
  { label: 'Job scope · Workshop' },
  { label: 'SRT / CCR', className: XL_COL },
  { label: 'Completed' },
];

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className={cn('size-3 shrink-0 text-neutral-400 transition-transform', open && 'rotate-90')}
      fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  );
}

/** Mobile: one tappable card per job, expanding in place. */
export function RecoveryCards({ rows, expandedId, onToggle, onReopen, reopening }: RowsProps) {
  return (
    <div className="card divide-y divide-neutral-100 md:hidden">
      {rows.map((r) => {
        const open = expandedId === r.id;
        return (
          <div key={r.id} className="px-4 py-3">
            <div
              role="button"
              tabIndex={0}
              aria-expanded={open}
              onClick={() => onToggle(r.id)}
              onKeyDown={activateOnKey(() => onToggle(r.id))}
              className="interactive cursor-pointer"
            >
              <div className="flex items-baseline justify-between gap-2">
                <PlateCell plate={r.vehicle_number} className="font-semibold" />
                <RefCell value={r.detail_id ?? ''} className="text-xs text-neutral-500" />
              </div>
              <p className="mt-0.5 text-xs text-neutral-500">
                {[r.company, recoveryCrew(r), fmtDateTime(r.completed_at)].filter(Boolean).join(' · ')}
              </p>
            </div>
            {open && <ExpandedDetail row={r} onReopen={() => onReopen(r.id)} reopening={reopening} />}
          </div>
        );
      })}
    </div>
  );
}

function RecoveryRow({ row: r, open, onToggle }: { row: CompletedRecovery; open: boolean; onToggle: () => void }) {
  const crew = recoveryCrew(r);
  return (
    <tr
      role="button"
      tabIndex={0}
      aria-expanded={open}
      onClick={onToggle}
      onKeyDown={activateOnKey(onToggle)}
      className="interactive cursor-pointer bg-white hover:bg-neutral-50"
    >
      <td className={cn(TD, PLATE_COL)}>
        <span className="flex items-center gap-1.5">
          <Chevron open={open} />
          <span className="min-w-0">
            <PlateCell plate={r.vehicle_number} className="font-semibold" />
            {r.vehicle_model && <TruncCell text={r.vehicle_model} className="max-w-[8rem] text-xs text-neutral-500" />}
          </span>
        </span>
      </td>
      <td className={cn(TD, XL_COL, 'text-neutral-500')}><RefCell value={r.detail_id} /></td>
      <td className={cn(TD, 'text-neutral-600')}>
        <TruncCell text={r.company} className="max-w-[10rem]" />
        {crew !== '—' && <TruncCell text={`SRT / CCR: ${crew}`} className="max-w-[10rem] text-xs text-neutral-500 xl:hidden" />}
      </td>
      <td className={cn(TD, 'text-neutral-600')}>
        <TruncCell text={r.job_scope || r.case_summary} className="max-w-[12rem]" />
        {r.send_to_workshop && <TruncCell text={`Workshop: ${r.send_to_workshop}`} className="max-w-[12rem] text-xs text-neutral-500" />}
      </td>
      <td className={cn(TD, XL_COL, 'whitespace-nowrap text-neutral-600')}>{crew}</td>
      <td className={cn(TD, 'whitespace-nowrap tabular-nums text-neutral-600')}>{fmtDateTime(r.completed_at, '—')}</td>
    </tr>
  );
}

/** Desktop: the list table; a row click opens the full job detail beneath it. */
export function RecoveryTable({ rows, expandedId, onToggle, onReopen, reopening }: RowsProps) {
  return (
    <div className="crm-list-table hidden overflow-x-auto md:block">
      <table className="w-full text-sm">
        <thead>
          <tr>
            {HEADERS.map((h) => <th key={h.label} className={cn(TH, h.className)}>{h.label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {rows.map((r) => {
            const open = expandedId === r.id;
            return (
              <Fragment key={r.id}>
                <RecoveryRow row={r} open={open} onToggle={() => onToggle(r.id)} />
                {open && (
                  <tr>
                    <td colSpan={HEADERS.length} className="bg-[var(--color-cream)]/40 px-4 py-3">
                      <ExpandedDetail row={r} onReopen={() => onReopen(r.id)} reopening={reopening} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
