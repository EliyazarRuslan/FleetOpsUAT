'use client';

import { useState } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import type { ReturnedJob } from '../_lib/types';

interface Props {
  jobs: ReturnedJob[];
  /** Reopen — status back to PENDING so the job returns to its slot panel. */
  handleSave: (id: string, key: string, value: string) => void;
}

function fmtTime(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' });
  } catch {
    return '—';
  }
}

/**
 * Ready To Return Vehicles — jobs flagged READY_RETURN (Ready to Return
 * button on a workshop row) plus the day's COMPLETED returns (Return Vehicle
 * button). Mirrors the Wait List band styling: dark collapsible header +
 * count badge. Rows are read-only with a Reopen action.
 */
export default function ReturnVehiclesSection({ jobs, handleSave }: Props) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div>
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        aria-controls="return-vehicles-panel"
        className={`flex w-full items-center justify-between gap-3 rounded-t-md bg-[var(--color-band-bg)] px-4 py-2.5 text-[var(--color-band-fg)] border border-neutral-200 border-b-[3px] border-b-[var(--color-gb-gold)] ${collapsed ? 'rounded-b-md' : ''}`}
      >
        <div className="flex items-center gap-3">
          <svg className={`size-4 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <h2 className="font-display text-sm font-semibold tracking-tight">Ready To Return Vehicles</h2>
        </div>
        <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs font-bold tabular-nums">{jobs.length}</span>
      </button>

      {!collapsed && (
        <div id="return-vehicles-panel" className="border border-t-0 border-neutral-200 rounded-b-xl overflow-x-auto bg-white">
          {jobs.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm italic text-neutral-400">
              Nothing here yet. Press Ready to Return on a workshop row (or Return Vehicle on a job) and the vehicle appears here.
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-neutral-50/80">
                  <th className="label-th w-32 p-3 text-left">Vehicle</th>
                  <th className="label-th p-3 text-left">Company</th>
                  <th className="label-th hidden p-3 text-left lg:table-cell">Workshop</th>
                  <th className="label-th hidden p-3 text-left lg:table-cell">Job Scope</th>
                  <th className="label-th w-20 p-3 text-left">Slot</th>
                  <th className="label-th w-28 p-3 text-left">Status</th>
                  <th className="label-th hidden w-28 p-3 text-left lg:table-cell">By</th>
                  <th className="label-th w-20 p-3 text-left">Time</th>
                  <th className="label-th w-24 p-3 text-right"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {jobs.map((j) => (
                  <tr key={j.id} className="hover:bg-neutral-50/50">
                    <td className="px-3 py-2.5">
                      <span className="block text-sm font-semibold text-charcoal">{j.vehicleNumber || '—'}</span>
                      {j.vehicleModel && <span className="block max-w-[120px] truncate text-xs text-neutral-400">{j.vehicleModel}</span>}
                    </td>
                    <td className="max-w-[180px] truncate px-3 py-2.5 text-neutral-600" title={j.company ?? ''}>{j.company || '—'}</td>
                    <td className="hidden max-w-[140px] truncate px-3 py-2.5 text-neutral-600 lg:table-cell">
                      {(j.workshopScopes.flatMap((p) => (p.workshop ? [p.workshop] : [])).join(' · ') || j.sendToWorkshop) || '—'}
                    </td>
                    <td className="hidden max-w-[220px] whitespace-normal break-words px-3 py-2.5 leading-snug text-neutral-600 lg:table-cell">
                      {(j.workshopScopes.flatMap((p) => (p.scope ? [p.scope] : [])).join(' · ') || j.jobScope) || '—'}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-neutral-500">{j.timeSlot || '—'}</td>
                    <td className="px-3 py-2.5">
                      <StatusBadge tone="warning" size="sm">Ready to Return</StatusBadge>
                    </td>
                    <td className="hidden px-3 py-2.5 text-neutral-600 lg:table-cell">{j.completedBy || '—'}</td>
                    <td className="px-3 py-2.5 tabular-nums text-neutral-500">{fmtTime(j.completedAt)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleSave(j.id, 'status', 'PENDING')}
                        className="interactive inline-flex h-6 items-center rounded-md border border-neutral-200 bg-white px-2 text-[10px] font-extrabold uppercase tracking-label text-neutral-700 hover:bg-neutral-50"
                        title="Reopen — job goes back to its slot"
                        aria-label={`Reopen job ${j.vehicleNumber ?? ''}`}
                      >
                        Reopen
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
