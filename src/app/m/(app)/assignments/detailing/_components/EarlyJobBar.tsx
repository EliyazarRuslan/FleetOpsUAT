'use client';

import Button from '@/components/ui/Button';
import { EarlyJobBadge } from '@/components/mobile/assignment-card/AssignmentBadges';
import { fmtSgTime } from '@/lib/sgTime';
import type { EarlyJobView } from '@/lib/claims/earlyStart';
import type { EarlyJobDepart } from '../_lib/useEarlyJobDepart';

interface EarlyJobBarProps {
  view: EarlyJobView;
  /** The visit's Start is pressed — Depart is over; only the result line stays. */
  started: boolean;
  /** Past the 07:00 opening on the SGT clock. */
  departOpen: boolean;
  departing: boolean;
  queued: boolean;
  error: string;
  onDepart: () => void;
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
 * Depart (D4): one tap when the CCR leaves, before Start. On a scheduled
 * Early Job it carries the "$25 — depart before 08:30" badge; on any other
 * job Depart is optional and has no money effect (R2). The line after the
 * tap is the server's verdict (its clock decides), or "will sync" while the
 * tap waits offline.
 */
export default function EarlyJobBar({ view, started, departOpen, departing, queued, error, onDepart }: EarlyJobBarProps) {
  const showBadge = view.state === 'SCHEDULED' && !view.departedAt && !started;
  const canDepart = !view.departedAt && !started;
  const line = departedLine(view, queued);
  if (!showBadge && !canDepart && !line) return null;
  return (
    <section aria-label="Depart" className="mb-2 flex flex-col gap-2">
      {showBadge && (
        <div>
          <EarlyJobBadge amount={view.amount} cutoff={view.cutoff} />
        </div>
      )}
      {canDepart && (
        <>
          <Button
            type="button"
            size="lg"
            variant="command"
            className="w-full"
            loading={departing}
            disabled={departing || !departOpen}
            aria-describedby="depart-hint"
            onClick={onDepart}
          >
            Depart
          </Button>
          <p id="depart-hint" className="text-2xs text-neutral-500">
            {departOpen ? 'Tap when you leave for the job' : `Depart opens at ${view.opensAt}`}
          </p>
        </>
      )}
      {/* Always mounted so screen readers announce the swap from tap to verdict. */}
      <p className="text-sm font-semibold text-[var(--color-charcoal)] empty:hidden" aria-live="polite">{line ?? ''}</p>
      {error && <p role="alert" className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
    </section>
  );
}

/** The bar wired to `useEarlyJobDepart` — renders nothing without a view. */
export function EarlyJobDepartBar({ early, started }: { early: EarlyJobDepart; started: boolean }) {
  if (!early.view) return null;
  return (
    <EarlyJobBar
      view={early.view}
      started={started}
      departOpen={early.departOpen}
      departing={early.departing}
      queued={early.queued}
      error={early.error}
      onDepart={early.depart}
    />
  );
}
