'use client';

import { FieldShell } from '@/components/ui/form/LockedAdornment';
import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useState } from 'react';
import { PlateCell } from '@/components/ui/table';
import Select from '@/components/ui/Select';
import { fmtDate } from '@/lib/format/date';
import { cn } from '@/lib/utils';
import {
  STATUS_OPTIONS,
  statusChipClass,
  daysLeftTone,
  daysLeftLabel,
  type LtaInspection,
  type LtaStatus,
} from './types';

interface LtaTableProps {
  rows: LtaInspection[];
  busy: boolean;
  /** Persist a status change for a row. */
  onStatusChange: (row: LtaInspection, status: LtaStatus) => void;
  /** Persist an edited remark for a row. */
  onRemarksSave: (row: LtaInspection, remarks: string) => void;
  /** Open the documents manager for a row. */
  onOpenDocs: (row: LtaInspection) => void;
}

/**
 * Desktop LTA inspection table.
 *
 * - Status is an inline `Select` with a tone dot.
 * - Remarks is an inline-editable cell: click to edit, blur / Enter to commit,
 *   Escape to cancel. Only fires `onRemarksSave` when the value actually changed.
 */
export default function LtaTable({ rows, busy, onStatusChange, onRemarksSave, onOpenDocs }: LtaTableProps) {
  return (
    <div className="overflow-hidden">
      {/* crm-list-table paints the gold list-page thead band (globals.css) */}
      <div className="crm-list-table overflow-x-auto">
        <table aria-busy={busy} className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-neutral-200">
              <th className="label-th px-4 py-2.5 text-left">Vehicle</th>
              <th className="label-th px-4 py-2.5 text-left">Status</th>
              <th className="label-th px-4 py-2.5 text-left">Inspection due</th>
              <th className="label-th px-4 py-2.5 text-right">Days left</th>
              <th className="label-th px-4 py-2.5 text-right">Svc days left</th>
              <th className="label-th px-4 py-2.5 text-left">Road tax expiry</th>
              <th className="label-th px-4 py-2.5 text-left">Remarks</th>
              <th className="label-th px-4 py-2.5 text-right">Docs</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {rows.map((row) => (
              <LtaRow
                key={row.id}
                row={row}
                disabled={busy}
                onStatusChange={onStatusChange}
                onRemarksSave={onRemarksSave}
                onOpenDocs={onOpenDocs}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface LtaRowProps {
  row: LtaInspection;
  disabled: boolean;
  onStatusChange: (row: LtaInspection, status: LtaStatus) => void;
  onRemarksSave: (row: LtaInspection, remarks: string) => void;
  onOpenDocs: (row: LtaInspection) => void;
}

/** The status menu, plus the row's current value when it is outside the known list. */
function statusOptionsFor(status: string): { value: string; label: string }[] {
  if (!status || STATUS_OPTIONS.some((o) => o.value === status)) return STATUS_OPTIONS;
  return [{ value: status, label: status }, ...STATUS_OPTIONS];
}

function LtaRow({ row, disabled, onStatusChange, onRemarksSave, onOpenDocs }: LtaRowProps) {
  const [editingRemarks, setEditingRemarks] = useState(false);
  const [draft, setDraft] = useState(row.remarks ?? '');

  const tone = statusChipClass(row.status);

  const commitRemarks = () => {
    setEditingRemarks(false);
    const next = draft.trim();
    if (next !== (row.remarks ?? '').trim()) {
      onRemarksSave(row, next);
    }
  };

  return (
    <tr className="hover:bg-neutral-50/50">
      <td className="px-4 py-2.5">
        <div><PlateCell plate={row.vehicleNumber} /></div>
        {row.model && <div className="text-xs text-neutral-500">{row.model}</div>}
      </td>

      <td className="px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', tone)} />
          <Select
            selectSize="compact"
            className="min-w-36"
            value={row.status}
            disabled={disabled}
            aria-label={`Status for ${row.vehicleNumber}`}
            onChange={(e) => onStatusChange(row, e.target.value as LtaStatus)}
            options={statusOptionsFor(row.status)}
          />
        </div>
      </td>

      <td className="px-4 py-2.5 text-neutral-700">{fmtDate(row.inspectionDueDate, '—')}</td>

      <td className={cn('px-4 py-2.5 text-right tabular-nums', daysLeftTone(row.daysLeft))}>
        {daysLeftLabel(row.daysLeft)}
      </td>

      <td className="px-4 py-2.5 text-right tabular-nums text-neutral-700">
        {row.svcDaysLeft == null ? '—' : `${row.svcDaysLeft}d`}
      </td>

      <td className="px-4 py-2.5 text-neutral-700">{fmtDate(row.roadTaxExpiry, '—')}</td>

      <td className="px-4 py-2.5 max-w-[280px]">
        {editingRemarks ? (
          <FieldShell locked={disabled}>
            <input
              type="text"
              autoFocus
              aria-label="Remarks"
              value={draft}
              disabled={disabled}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitRemarks}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitRemarks();
                } else if (e.key === 'Escape') {
                  setDraft(row.remarks ?? '');
                  setEditingRemarks(false);
                }
              }}
              className={cn(
                // flat-allow: inline remarks input
                'kit-text-field h-7 w-full rounded-md border border-neutral-200 bg-surface-raised px-2 [--field-padding:0.5rem] text-xs text-ink',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1',
              )}
              placeholder="Add remarks…"
            />
          </FieldShell>
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setDraft(row.remarks ?? '');
              setEditingRemarks(true);
            }}
            className={cn(
              'dashboard-touch w-full truncate rounded-md px-2 py-1 text-left text-xs transition-colors',
              'hover:bg-neutral-100 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
              row.remarks ? 'text-neutral-700' : 'text-neutral-500 italic',
            )}
            title={row.remarks ?? 'Click to add remarks'}
          >
            {row.remarks || 'Add remarks…'}
          </button>
        )}
      </td>

      <td className="px-4 py-2.5 text-right">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onOpenDocs(row)}
          aria-label={`Documents for ${row.vehicleNumber}`}
          className={cn(
            'dashboard-touch inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
            'text-ink hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
            DISABLED_CONTROL,
            'disabled:bg-transparent disabled:border-transparent',
          )}
        >
          <svg className="size-4" aria-hidden fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
          </svg>
          Docs
        </button>
      </td>
    </tr>
  );
}
