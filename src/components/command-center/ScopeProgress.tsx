'use client';

import { useState } from 'react';
import { fmtDateTime, fmtTime } from '@/lib/format/date';
import RunnerTimeline from './RunnerTimeline';
import StatusBadge from '@/components/ui/StatusBadge';
import {
  normalizeWorkshopScopes,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';

type ScopeStatus =
  | 'PENDING'
  | 'DISPATCHED'
  | 'STARTED'
  | 'DELIVERED'
  | 'COLLECTED'
  | 'RETURNED'
  | 'COMPLETED'
  | 'FAILED';

interface ScopeProgressProps {
  jobId: string;
  /** Workshop & Job Scope pairs (array or raw JSON string). Jobs without
   *  pairs (breakdowns, legacy) fall back to the raw runner timeline. */
  workshopScopes?: WorkshopScopePair[] | string | null;
}

/**
 * Scope-centric progress panel — one row per workshop visit, driven by the
 * pair stamps (dispatchedAt / startedAt / completedAt / failures) instead of
 * the token-event feed. The raw runner timeline stays available behind a
 * collapsed History toggle for auditing.
 */
export default function ScopeProgress({ jobId, workshopScopes }: ScopeProgressProps) {
  const pairs = normalizeWorkshopScopes(workshopScopes).filter(
    (p) => p.workshop.trim() || p.scope.trim(),
  );

  // No pairs (breakdown case / legacy job) — the token feed is the only trail.
  if (pairs.length === 0) {
    return <RunnerTimeline jobId={jobId} />;
  }

  return (
    <div className="space-y-2">
      {/* flat-allow: shared with recoveries; flat CSS turns this into plain rows */}
      <div className="flat-unbox divide-y divide-neutral-100 rounded-lg border border-neutral-200 bg-surface-raised">
        {pairs.map((p, i) => (
          <ScopeRow key={i} pair={p} /> // react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only positional summary of the pairs array
        ))}
      </div>
      <HistoryToggle jobId={jobId} />
    </div>
  );
}

function scopeStatus(p: WorkshopScopePair): ScopeStatus {
  if (p.unsuccessful) return 'FAILED';
  if (p.completed) return 'COMPLETED';
  // Returned outranks everything below — the vehicle left the CCR's hands
  // again. Delivered outranks Collected: on a workshop leg the delivery
  // follows the collection, and on a rental handover (Delivered /
  // Delivered+Collected press) it marks the visit awaiting Submit Job.
  if (p.returnedAt) return 'RETURNED';
  if (p.deliveredAt) return 'DELIVERED';
  if (p.collectedAt) return 'COLLECTED';
  if (p.startedAt) return 'STARTED';
  if (p.ccr?.trim()) return 'DISPATCHED';
  return 'PENDING';
}

const DOT_TONE: Record<ScopeStatus, string> = {
  PENDING: 'bg-neutral-300',
  DISPATCHED: 'bg-[var(--color-primary)] animate-pulse',
  STARTED: 'bg-sky-500 animate-pulse',
  DELIVERED: 'bg-teal-500 animate-pulse',
  COLLECTED: 'bg-indigo-500 animate-pulse',
  RETURNED: 'bg-violet-500 animate-pulse',
  COMPLETED: 'bg-emerald-500',
  FAILED: 'bg-amber-500',
};

interface Milestone { label: string; at: string }

/** The visit's stamped milestones in lifecycle order (Failed last, when it is the current state). */
function visitMilestones(pair: WorkshopScopePair, status: ScopeStatus): Milestone[] {
  const stamps: [string, string | undefined][] = [
    ['Dispatched', pair.dispatchedAt],
    ['Started', pair.startedAt],
    ['Collected', pair.collectedAt],
    ['Delivered', pair.deliveredAt],
    ['Returned', pair.returnedAt],
    ['Completed', pair.completedAt],
  ];
  const out = stamps.flatMap(([label, at]) => (at ? [{ label, at }] : []));
  const lastFailure = pair.failures?.[pair.failures.length - 1];
  return status === 'FAILED' && lastFailure ? [...out, { label: 'Failed', at: lastFailure.at }] : out;
}

/** The CCR closed this visit with "Replacement stays with customer" — no
 *  RETURN reading here; it is asked on the visit that brings it back. */
function ReplacementKeptChip({ pair }: { pair: WorkshopScopePair }) {
  if (!pair.replacementKeptAt) return null;
  return (
    <span
      title={`${pair.replacementKeptBy ?? '—'} · ${fmtTime(pair.replacementKeptAt)}`}
      // flat-allow: status chip
      className="rounded-sm bg-[var(--status-warning-bg)] px-2 py-0.5 text-xs font-bold text-[var(--status-warning-fg)]"
    >
      Repl. kept by customer
    </span>
  );
}

function ScopeRow({ pair }: { pair: WorkshopScopePair }) {
  const status = scopeStatus(pair);
  const milestones = visitMilestones(pair, status);

  return (
    <div className="flex items-start gap-2.5 px-3 py-2">
      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT_TONE[status]}`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          {pair.workshop.trim() && (
            <span className="rounded-sm bg-neutral-100 px-1.5 py-0.5 text-xs font-semibold text-neutral-600">
              {pair.workshop.trim()}
            </span>
          )}
          <span className="text-sm font-semibold text-ink">
            {pair.scope.trim() || '—'}
          </span>
          {pair.ccr?.trim() && (
            <span className="text-xs text-neutral-500">— {pair.ccr.trim()}</span>
          )}
        </div>
        {milestones.length > 0 ? (
          <p className="mt-0.5 tabular-nums text-xs text-neutral-500">
            {milestones.map((m, i) => (
              <span key={m.label}>
                {i > 0 && <span className="mx-1 text-neutral-500">→</span>}
                {m.label} {formatStamp(m.at)}
              </span>
            ))}
          </p>
        ) : (
          <p className="mt-0.5 text-xs italic text-neutral-500">
            {status === 'PENDING' ? 'Not dispatched yet' : 'Awaiting activity'}
          </p>
        )}
      </div>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <StatusBadge status={status} size="sm" />
        <ReplacementKeptChip pair={pair} />
      </span>
    </div>
  );
}

/** Raw token-event feed, collapsed by default — the audit trail. */
function HistoryToggle({ jobId }: { jobId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="interactive touch-hit flex items-center gap-1.5 rounded px-1 py-0.5 text-xs font-semibold text-neutral-500 hover:text-neutral-600"
      >
        <svg
          aria-hidden
          className={`size-3 transition-transform ${open ? 'rotate-90' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
        History
      </button>
      {open && (
        <div className="mt-1.5">
          <RunnerTimeline jobId={jobId} />
        </div>
      )}
    </div>
  );
}

function formatStamp(iso: string): string {
  return fmtDateTime(iso);
}
