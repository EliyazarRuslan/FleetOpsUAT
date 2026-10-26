'use client';

import { useId } from 'react';
import StatStrip from '@/components/ui/stat/StatStrip';
import type { StatStripItem } from '@/components/ui/stat/StatStrip';
import { slotBooked } from '../_lib/boardCounts';
import { slotRangeLabel } from '../_lib/slotLabel';
import { rentalLaneBuckets } from '@/lib/rentalState';

interface SummaryStripProps {
  summary: { total: number; picCount: number; completed: number };
  detail: { slots: Record<string, unknown[]>; slotBooked?: Record<string, number> } | undefined;
  /** Timed lanes with Traffic's live capacities — same list the table uses. */
  timedSlots: { key: string; label: string; maxSlots?: number }[];
  waitlistCount: number;
  breakdownCount: number;
  readyReturnCount: number;
  /** The tile currently filtering the board (`?kpi=`); null = none. */
  selected?: string | null;
  /** A tile was clicked — the page toggles its filter (see ../_lib/kpiFocus). */
  onTileClick?: (key: string) => void;
}

/** One tile per timed lane: booked/capacity, the number every capacity
 *  readout on the planner shows (shared rule: ../_lib/boardCounts). */
function slotItems(
  detail: SummaryStripProps['detail'],
  timedSlots: SummaryStripProps['timedSlots'],
  tile: (key: string) => Pick<StatStripItem, 'onClick' | 'selected'>,
): StatStripItem[] {
  if (!detail) return [];
  return timedSlots.map((sm) => ({
    key: sm.key,
    label: slotRangeLabel(sm.label),
    value: slotBooked(detail.slotBooked, sm.key, (detail.slots[sm.key] ?? []).length),
    sub: sm.maxSlots ? `booked of ${sm.maxSlots}` : undefined,
    ...tile(sm.key),
  }));
}

/** The day's KPIs; each tile filters the table view to its section (pressed
 *  while selected); "Total jobs" clears the filter. */
export default function SummaryStrip({ summary, detail, timedSlots, waitlistCount, breakdownCount, readyReturnCount, selected = null, onTileClick }: SummaryStripProps) {
  const totalScopeId = useId();
  const tile = (key: string): Pick<StatStripItem, 'onClick' | 'selected'> => ({
    onClick: onTileClick ? () => onTileClick(key) : undefined,
    selected: key === 'total' ? selected === null : selected === key,
  });
  // Open Rental lane only (legacy RETURNS rows without a plate count too).
  const openRentalCount = rentalLaneBuckets(
    (detail?.slots ?? {}) as Record<string, { replacementVehicle?: string | null }[]>,
  ).OPEN_RENTAL.length;
  const completionPercent = summary.total > 0
    ? Math.min(100, Math.max(0, Math.round((summary.completed / summary.total) * 100)))
    : 0;
  const items: StatStripItem[] = [
    ...slotItems(detail, timedSlots, tile),
    { key: 'ready-return', label: 'Ready to return', value: readyReturnCount, ...tile('ready-return') },
    { key: 'waitlist', label: 'Wait list', value: waitlistCount, ...tile('waitlist') },
    { key: 'open-rental', label: 'Open rental', value: openRentalCount, ...tile('open-rental') },
    { key: 'breakdown', label: 'Open breakdown cases', sub: 'All dates', value: breakdownCount, tone: 'danger', ...tile('breakdown') },
  ];
  return (
    <section aria-label="Daily job summary" className="space-y-4">
      <div className="card planner-summary">
        <p className="planner-summary-caption text-xs tracking-label">
          <span aria-hidden="true" />Daily operations
        </p>
        <div className="planner-summary-grid">
          <button type="button" onClick={() => onTileClick?.('total')} aria-pressed={selected === null} className="interactive planner-summary-total" aria-label={`Total Jobs: ${summary.total}`} aria-describedby={totalScopeId}>
            <dl className="flex flex-col gap-1">
              <dt className="planner-summary-label">Total jobs</dt>
              <dd className="planner-summary-value planner-summary-lead">{summary.total}</dd>
              <dd id={totalScopeId} className="planner-summary-detail text-xs">Excl. cancelled</dd>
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
      <StatStrip items={items} />
    </section>
  );
}
