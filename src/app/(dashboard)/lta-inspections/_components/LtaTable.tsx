'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import {
  STATUS_OPTIONS,
  STATUS_TONE,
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
}

function fmtDate(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-SG', { day: '2-digit', month: 'short', year: 'numeric' });
}

/**
 * Desktop LTA inspection table.
 *
 * - Status is an inline `<select>` styled per its tone.
 * - Remarks is an inline-editable cell: click to edit, blur / Enter to commit,
 *   Escape to cancel. Only fires `onRemarksSave` when the value actually changed.
 */
export default function LtaTable({ rows, busy, onStatusChange, onRemarksSave }: LtaTableProps) {
  return (
    <div className="card overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50/60">
              <th className="label-th px-4 py-2.5 text-left">Vehicle</th>
              <th className="label-th px-4 py-2.5 text-left">Status</th>
              <th className="label-th px-4 py-2.5 text-left">Inspection Due</th>
              <th className="label-th px-4 py-2.5 text-right">Days Left</th>
              <th className="label-th px-4 py-2.5 text-right">Svc Days Left</th>
              <th className="label-th px-4 py-2.5 text-left">Road Tax Expiry</th>
              <th className="label-th px-4 py-2.5 text-left">Remarks</th>
            </tr>
          </thead>
          <tbody className={cn('divide-y divide-neutral-100', busy && 'opacity-60')}>
            {rows.map((row) => (
              <LtaRow
                key={row.id}
                row={row}
                disabled={busy}
                onStatusChange={onStatusChange}
                onRemarksSave={onRemarksSave}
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
}

function LtaRow({ row, disabled, onStatusChange, onRemarksSave }: LtaRowProps) {
  const [editingRemarks, setEditingRemarks] = useState(false);
  const [draft, setDraft] = useState(row.remarks ?? '');

  const tone = STATUS_TONE[row.status] ?? 'bg-neutral-50 text-neutral-700 border-neutral-200';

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
        <div className="font-medium text-charcoal">{row.vehicleNumber}</div>
        {row.model && <div className="text-xs text-neutral-400">{row.model}</div>}
      </td>

      <td className="px-4 py-2.5">
        <select
          value={STATUS_OPTIONS.some((o) => o.value === row.status) ? row.status : ''}
          disabled={disabled}
          aria-label={`Status for ${row.vehicleNumber}`}
          onChange={(e) => onStatusChange(row, e.target.value as LtaStatus)}
          className={cn(
            'h-7 rounded-full border px-2.5 text-xs font-semibold appearance-none',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
            'disabled:cursor-not-allowed',
            tone,
          )}
        >
          {!STATUS_OPTIONS.some((o) => o.value === row.status) && (
            <option value="" disabled>
              {row.status || '—'}
            </option>
          )}
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </td>

      <td className="px-4 py-2.5 text-neutral-700">{fmtDate(row.inspectionDueDate)}</td>

      <td className={cn('px-4 py-2.5 text-right tabular-nums', daysLeftTone(row.daysLeft))}>
        {daysLeftLabel(row.daysLeft)}
      </td>

      <td className="px-4 py-2.5 text-right tabular-nums text-neutral-700">
        {row.svcDaysLeft == null ? '—' : `${row.svcDaysLeft}d`}
      </td>

      <td className="px-4 py-2.5 text-neutral-700">{fmtDate(row.roadTaxExpiry)}</td>

      <td className="px-4 py-2.5 max-w-[280px]">
        {editingRemarks ? (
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
              'h-7 w-full rounded-md border border-neutral-200 bg-white px-2 text-xs text-neutral-900',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
            )}
            placeholder="Add remarks…"
          />
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setDraft(row.remarks ?? '');
              setEditingRemarks(true);
            }}
            className={cn(
              'w-full truncate rounded-md px-2 py-1 text-left text-xs transition-colors',
              'hover:bg-neutral-100 disabled:cursor-not-allowed',
              row.remarks ? 'text-neutral-700' : 'text-neutral-400 italic',
            )}
            title={row.remarks ?? 'Click to add remarks'}
          >
            {row.remarks || 'Add remarks…'}
          </button>
        )}
      </td>
    </tr>
  );
}
