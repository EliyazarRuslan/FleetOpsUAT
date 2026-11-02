'use client';

import KpiCard from './KpiCard';
import { TIMED_SLOT_META } from '../_lib/constants';
import { rentalLaneBuckets } from '@/lib/rentalState';

interface SummaryStripProps {
  summary: { total: number; picCount: number; completed: number };
  detail: { slots: Record<string, unknown[]> } | undefined;
  waitlistCount: number;
  breakdownCount: number;
  readyReturnCount: number;
  isSaving: boolean;
  onTotalClick?: () => void;
  onSlotClick?: (slotKey: string) => void;
  onWaitlistClick?: () => void;
  onOpenRentalClick?: () => void;
  onBreakdownClick?: () => void;
  onReadyReturnClick?: () => void;
}

/** One responsive summary surface, preserving each metric and jump action. */
export default function SummaryStrip({ summary, detail, waitlistCount, breakdownCount, readyReturnCount, isSaving, onTotalClick, onSlotClick, onWaitlistClick, onOpenRentalClick, onBreakdownClick, onReadyReturnClick }: SummaryStripProps) {
  // Open Rental lane only (legacy RETURNS rows without a plate count too).
  const openRentalCount = rentalLaneBuckets(
    (detail?.slots ?? {}) as Record<string, { replacementVehicle?: string | null }[]>,
  ).OPEN_RENTAL.length;
  const completionPercent = summary.total > 0
    ? Math.min(100, Math.max(0, Math.round((summary.completed / summary.total) * 100)))
    : 0;
  return (
    <section aria-label="Daily job summary" className="space-y-4">
      <div className="card planner-summary">
        <p className="planner-summary-caption text-xs tracking-label">
          <span aria-hidden="true" />Daily operations
        </p>
        <div className="planner-summary-grid">
          <button type="button" onClick={onTotalClick} className="interactive planner-summary-total" aria-label={`Total Jobs: ${summary.total}`}>
            <dl className="flex flex-col gap-1">
              <dt className="planner-summary-label">Total jobs</dt>
              <dd className="planner-summary-value planner-summary-lead">{summary.total}</dd>
            </dl>
          </button>
          <div className="planner-summary-completion">
            <dl>
              <dt className="planner-summary-label">Completed</dt>
              <dd className="planner-summary-value">{summary.completed}</dd>
            </dl>
            <progress className="planner-summary-progress" aria-label="Job completion" max={100} value={completionPercent} />
            <p className="planner-summary-detail text-xs tabular-nums">{summary.completed} of {summary.total} jobs · {completionPercent}%</p>
          </div>
          <div className="planner-summary-crew">
            <dl className="flex flex-col gap-1">
              <dt className="planner-summary-label">CCEs</dt>
              <dd className="planner-summary-value">{summary.picCount}</dd>
            </dl>
          </div>
        </div>
      </div>
      <div className="planner-lanes" role="group" aria-label="Jump to job section">
        {detail && TIMED_SLOT_META.map((slot) => (
          <KpiCard key={slot.key} label={slot.label} value={(detail.slots[slot.key] ?? []).length} onClick={onSlotClick ? () => onSlotClick(slot.key) : undefined} />
        ))}
        <KpiCard label="Ready To Return" value={readyReturnCount} onClick={onReadyReturnClick} />
        <KpiCard label="Waitlist" value={waitlistCount} onClick={onWaitlistClick} />
        <KpiCard label="Open Rental" value={openRentalCount} accent onClick={onOpenRentalClick} />
        <KpiCard label="Breakdown" value={breakdownCount} danger onClick={onBreakdownClick} />
      </div>
      {isSaving && <p role="status" className="text-xs text-neutral-500">Saving…</p>}
    </section>
  );
}
