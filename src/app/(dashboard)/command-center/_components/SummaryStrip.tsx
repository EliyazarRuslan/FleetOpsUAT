'use client';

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
  const tile = (key: string): Pick<StatStripItem, 'onClick' | 'selected'> => ({
    onClick: onTileClick ? () => onTileClick(key) : undefined,
    selected: key === 'total' ? selected === null : selected === key,
  });
  // Open Rental lane only (legacy RETURNS rows without a plate count too).
  const openRentalCount = rentalLaneBuckets(
    (detail?.slots ?? {}) as Record<string, { replacementVehicle?: string | null }[]>,
  ).OPEN_RENTAL.length;
  const items: StatStripItem[] = [
    // Every non-cancelled job dated today, all lanes — the calendar's day number.
    { key: 'total', label: 'Total jobs', sub: 'Excl. cancelled', value: summary.total, ...tile('total') },
    ...slotItems(detail, timedSlots, tile),
    { key: 'ready-return', label: 'Ready to return', value: readyReturnCount, ...tile('ready-return') },
    { key: 'waitlist', label: 'Wait list', value: waitlistCount, ...tile('waitlist') },
    { key: 'open-rental', label: 'Open rental', value: openRentalCount, ...tile('open-rental') },
    { key: 'breakdown', label: 'Open breakdown cases', sub: 'All dates', value: breakdownCount, tone: 'danger', ...tile('breakdown') },
  ];
  return <StatStrip items={items} />;
}
