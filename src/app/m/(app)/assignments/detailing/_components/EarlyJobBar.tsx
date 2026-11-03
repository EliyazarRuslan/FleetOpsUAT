'use client';

import EarlyJobTag from '@/components/mobile/kit/EarlyJobTag';
import { fmtSgTime } from '@/lib/sgTime';
import type { EarlyJobView } from '@/lib/claims/earlyStart';
import type { EarlyJobDepart } from '../_lib/useEarlyJobDepart';

interface EarlyJobBarProps {
  view: EarlyJobView;
  /** The visit's Start is pressed — Depart is over; only the result line stays. */
  started: boolean;
  queued: boolean;
  error: string;
}

function departedLine(view: EarlyJobView, queued: boolean): string | null {
  if (!view.departedAt) return null;
  const t = fmtSgTime(view.departedAt);
  if (queued) return `Departed ${t} — will sync when online`;
  if (view.state === 'ON_TIME') return `Departed ${t} ✓`;
  if (view.state === 'RESTORED') return `Departed ${t} — restored by Traffic ✓`;
  if (view.state === 'LATE') {
    return view.capReached
      ? `Departed ${t} — already have an early $${view.amount} today, held for Traffic`
      : `Departed ${t} — held for Traffic`;
  }
  return `Departed ${t}`;
}

/**
 * Depart status (D4): the "$25 — depart before 08:30" tag on a scheduled
 * Early Job, the server's verdict after the tap (its clock decides) or
 * "will sync" while the tap waits offline, and the Depart error. The Depart
 * button itself is the action bar's next action (`deriveNextAction`).
 */
export default function EarlyJobBar({ view, started, queued, error }: EarlyJobBarProps) {
  const showTag = view.state === 'SCHEDULED' && !view.departedAt && !started;
  const canDepart = !view.departedAt && !started;
  const line = departedLine(view, queued);
  if (!showTag && !canDepart && !line) return null;
  return (
    <section aria-label="Depart" className="flex flex-col gap-1.5">
      {showTag && <EarlyJobTag amount={view.amount} cutoff={view.cutoff} />}
      {/* Always mounted so screen readers announce the swap from tap to verdict. */}
      <p className="text-mobile-support font-semibold text-[var(--color-charcoal)] empty:hidden" aria-live="polite">{line ?? ''}</p>
      {error && <p role="alert" className="text-mobile-support text-[var(--status-danger-fg)]">{error}</p>}
    </section>
  );
}

/** The status wired to `useEarlyJobDepart` — renders nothing without a view. */
export function EarlyJobDepartBar({ early, started }: { early: EarlyJobDepart; started: boolean }) {
  if (!early.view) return null;
  return <EarlyJobBar view={early.view} started={started} queued={early.queued} error={early.error} />;
}

/** Before Start: the tag, verdict and error above the action bar's Depart. */
export function DepartStatus({ early, started }: { early: EarlyJobDepart; started: boolean }) {
  return started ? null : <EarlyJobDepartBar early={early} started={false} />;
}

/** After Start: only the Depart verdict stays, in the form body. */
export function DepartResult({ early, started }: { early: EarlyJobDepart; started: boolean }) {
  return started ? <EarlyJobDepartBar early={early} started /> : null;
}
