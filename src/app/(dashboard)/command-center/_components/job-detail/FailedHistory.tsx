'use client';

import { useState } from 'react';
import type { DetailingJob } from '../../_lib/types';
import { normalizeWorkshopScopes } from '../../_lib/workshopScopes';

/** dd MMM HH:mm (SGT) for the Failed History rows. */
function fmtFailedAt(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-SG', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Singapore',
  });
}

interface FailedHistoryProps {
  jobId: string;
  workshopScopes: DetailingJob['workshopScopes'];
}

/**
 * Failed History — every FAILED tick ever recorded on this job's workshop
 * visits (append-only; unticking FAILED never erases it). Each tick freed the
 * live CCR for reassignment; the who/when lands here, newest first. Renders
 * nothing when the job has no failures.
 */
export default function FailedHistory({ jobId, workshopScopes }: FailedHistoryProps) {
  const [open, setOpen] = useState(false);
  const failures = normalizeWorkshopScopes(workshopScopes)
    .flatMap((p) => (p.failures ?? []).map((f) => ({ workshop: p.workshop, scope: p.scope, ccr: f.ccr, at: f.at, reason: f.reason })))
    .sort((a, b) => b.at.localeCompare(a.at));
  if (failures.length === 0) return null;
  return (
    <div className="col-span-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={`failed-history-${jobId}`}
        className="interactive flex items-center gap-1.5 rounded text-xs font-semibold uppercase tracking-wider text-[var(--status-danger-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40"
      >
        <svg className={`size-3 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
        Failed History
        <span className="rounded-full bg-[var(--status-danger-bg)] px-1.5 py-0.5 text-3xs font-bold text-[var(--status-danger-fg)]">{failures.length}</span>
      </button>
      {open && (
      <div id={`failed-history-${jobId}`} className="mt-1.5 divide-y divide-[var(--status-danger-border)] rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/50">
        {failures.map((f) => (
          <div key={`${f.workshop}-${f.scope}-${f.at}`} className="px-3 py-1.5 text-xs">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="font-semibold text-ink">{f.workshop || '—'}</span>
              <span className="min-w-0 flex-1 truncate text-neutral-600" title={f.scope}>{f.scope || '—'}</span>
              <span className="text-3xs font-extrabold uppercase tracking-label text-[var(--status-danger-fg)]">
                {f.ccr || 'Unassigned'}
              </span>
              <span className="tabular-nums text-neutral-500">{fmtFailedAt(f.at)}</span>
            </div>
            {f.reason && (
              <p className="mt-0.5 text-2xs italic text-[var(--status-danger-fg)]/80">“{f.reason}”</p>
            )}
          </div>
        ))}
      </div>
      )}
    </div>
  );
}
