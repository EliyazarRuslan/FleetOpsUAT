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
  onTotalClick?: () => void;
  onSlotClick?: (slotKey: string) => void;
  onWaitlistClick?: () => void;
  onOpenRentalClick?: () => void;
  onBreakdownClick?: () => void;
  onReadyReturnClick?: () => void;
}

/** One tile per timed lane: booked/capacity, the number every capacity
 *  readout on the planner shows (shared rule: ../_lib/boardCounts). */
function slotItems(
  detail: SummaryStripProps['detail'],
  timedSlots: SummaryStripProps['timedSlots'],
  onSlotClick: SummaryStripProps['onSlotClick'],
): StatStripItem[] {
  if (!detail) return [];
  return timedSlots.map((sm) => ({
    key: sm.key,
    label: slotRangeLabel(sm.label),
    value: slotBooked(detail.slotBooked, sm.key, (detail.slots[sm.key] ?? []).length),
    sub: sm.maxSlots ? `booked of ${sm.maxSlots}` : undefined,
    onClick: onSlotClick ? () => onSlotClick(sm.key) : undefined,
  }));
}

/** The day's KPIs; each tile jumps to its section on the table view. */
export default function SummaryStrip({ summary, detail, timedSlots, waitlistCount, breakdownCount, readyReturnCount, onTotalClick, onSlotClick, onWaitlistClick, onOpenRentalClick, onBreakdownClick, onReadyReturnClick }: SummaryStripProps) {
  // Open Rental lane only (legacy RETURNS rows without a plate count too).
  const openRentalCount = rentalLaneBuckets(
    (detail?.slots ?? {}) as Record<string, { replacementVehicle?: string | null }[]>,
  ).OPEN_RENTAL.length;
  const items: StatStripItem[] = [
    // Every non-cancelled job dated today, all lanes — the calendar's day number.
    { key: 'total', label: 'Total jobs', sub: 'Excl. cancelled', value: summary.total, onClick: onTotalClick },
    ...slotItems(detail, timedSlots, onSlotClick),
    { key: 'ready-return', label: 'Ready to return', value: readyReturnCount, onClick: onReadyReturnClick },
    { key: 'waitlist', label: 'Wait list', value: waitlistCount, onClick: onWaitlistClick },
    { key: 'open-rental', label: 'Open rental', value: openRentalCount, onClick: onOpenRentalClick },
    { key: 'breakdown', label: 'Open breakdown cases', sub: 'All dates', value: breakdownCount, tone: 'danger', onClick: onBreakdownClick },
  ];
  return <StatStrip items={items} />;
}
