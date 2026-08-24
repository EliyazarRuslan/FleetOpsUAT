'use client';

import { useState } from 'react';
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

function fmtDate(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-SG', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

/**
 * Desktop LTA inspection table.
 *
 * - Status is an inline `<select>` styled per its tone.
 * - Remarks is an inline-editable cell: click to edit, blur / Enter to commit,
 *   Escape to cancel. Only fires `onRemarksSave` when the value actually changed.
 */
export default function LtaTable({ rows, busy, onStatusChange, onRemarksSave, onOpenDocs }: LtaTableProps) {
  return (
    <div className="card overflow-hidden p-0">
      {/* crm-list-table paints the gold list-page thead band (globals.css) */}
      <div className="crm-list-table overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-neutral-200">
              <th className="label-th px-4 py-2.5 text-left">Vehicle</th>
              <th className="label-th px-4 py-2.5 text-left">Status</th>
              <th className="label-th px-4 py-2.5 text-left">Inspection Due</th>
              <th className="label-th px-4 py-2.5 text-right">Days Left</th>
              <th className="label-th px-4 py-2.5 text-right">Svc Days Left</th>
              <th className="label-th px-4 py-2.5 text-left">Road Tax Expiry</th>
              <th className="label-th px-4 py-2.5 text-left">Remarks</th>
              <th className="label-th px-4 py-2.5 text-right">Docs</th>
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

      <td className="px-4 py-2.5 text-right">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onOpenDocs(row)}
          aria-label={`Documents for ${row.vehicleNumber}`}
          className={cn(
            'inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
            'text-charcoal hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50',
          )}
        >
          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
          </svg>
          Docs
        </button>
      </td>
    </tr>
  );
}
