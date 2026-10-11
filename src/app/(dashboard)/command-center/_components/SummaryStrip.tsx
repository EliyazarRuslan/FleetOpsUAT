'use client';

import StatStrip from '@/components/ui/stat/StatStrip';
import type { StatStripItem } from '@/components/ui/stat/StatStrip';
import { TIMED_SLOT_META } from '../_lib/constants';
import { slotRangeLabel } from '../_lib/slotLabel';
import { rentalLaneBuckets } from '@/lib/rentalState';

interface SummaryStripProps {
  summary: { total: number; picCount: number; completed: number };
  detail: { slots: Record<string, unknown[]> } | undefined;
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

function slotItems(detail: SummaryStripProps['detail'], onSlotClick: SummaryStripProps['onSlotClick']): StatStripItem[] {
  if (!detail) return [];
  return TIMED_SLOT_META.map((sm) => ({
    key: sm.key,
    label: slotRangeLabel(sm.label),
    value: (detail.slots[sm.key] ?? []).length,
    onClick: onSlotClick ? () => onSlotClick(sm.key) : undefined,
  }));
}

/** The day's KPIs; each tile jumps to its section on the table view. */
export default function SummaryStrip({ summary, detail, waitlistCount, breakdownCount, readyReturnCount, onTotalClick, onSlotClick, onWaitlistClick, onOpenRentalClick, onBreakdownClick, onReadyReturnClick }: SummaryStripProps) {
  // Open Rental lane only (legacy RETURNS rows without a plate count too).
  const openRentalCount = rentalLaneBuckets(
    (detail?.slots ?? {}) as Record<string, { replacementVehicle?: string | null }[]>,
  ).OPEN_RENTAL.length;
  const items: StatStripItem[] = [
    { key: 'total', label: 'Total jobs', value: summary.total, onClick: onTotalClick },
    ...slotItems(detail, onSlotClick),
    { key: 'ready-return', label: 'Ready to return', value: readyReturnCount, onClick: onReadyReturnClick },
    { key: 'waitlist', label: 'Wait list', value: waitlistCount, onClick: onWaitlistClick },
    { key: 'open-rental', label: 'Open rental', value: openRentalCount, onClick: onOpenRentalClick },
    { key: 'breakdown', label: 'Open breakdown cases', sub: 'All dates', value: breakdownCount, tone: 'danger', onClick: onBreakdownClick },
  ];
  return <StatStrip items={items} />;
}
