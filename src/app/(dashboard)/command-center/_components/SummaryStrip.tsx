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

/** KPI rail rendered above the search bar. Two layouts share the same KpiCard. */
export default function SummaryStrip({ summary, detail, waitlistCount, breakdownCount, readyReturnCount, isSaving, onTotalClick, onSlotClick, onWaitlistClick, onOpenRentalClick, onBreakdownClick, onReadyReturnClick }: SummaryStripProps) {
  // Open Rental lane only (legacy RETURNS rows without a plate count too).
  const openRentalCount = rentalLaneBuckets(
    (detail?.slots ?? {}) as Record<string, { replacementVehicle?: string | null }[]>,
  ).OPEN_RENTAL.length;
  return (
    <>
      {/* Narrow viewports (<md): responsive grid that expands from 2-up
          on phones to 3-up on sm. KpiCard labels already truncate, so
          cells flex without the "Waitlist" label clipping. md+ uses
          the horizontal rail below. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 md:hidden">
        <KpiCard label="Total Jobs" value={summary.total} onClick={onTotalClick} />
        {detail && TIMED_SLOT_META.map((sm) => {
          const count = (detail.slots[sm.key] ?? []).length;
          return <KpiCard key={sm.key} label={sm.label} value={count} onClick={onSlotClick ? () => onSlotClick(sm.key) : undefined} />;
        })}
        <KpiCard label="Ready To Return" value={readyReturnCount} onClick={onReadyReturnClick} />
        <KpiCard label="Waitlist" value={waitlistCount} onClick={onWaitlistClick} />
        <KpiCard label="Open Rental" value={openRentalCount} accent onClick={onOpenRentalClick} />
        <KpiCard label="Breakdown" value={breakdownCount} danger onClick={onBreakdownClick} />
        {isSaving && <span className="col-span-2 sm:col-span-3 text-center text-xs text-[var(--color-neutral-500)] animate-pulse">Saving…</span>}
      </div>

      {/* md+: wrap onto multiple rows so dispatchers see every KPI without horizontal scroll */}
      <div className="hidden md:block">
        <div className="flex flex-wrap gap-2 pb-1">
          <KpiCard label="Total Jobs" value={summary.total} size="lg" onClick={onTotalClick} />
          {detail && TIMED_SLOT_META.map((sm) => {
            const count = (detail.slots[sm.key] ?? []).length;
            return <KpiCard key={sm.key} label={sm.label} value={count} size="lg" onClick={onSlotClick ? () => onSlotClick(sm.key) : undefined} />;
          })}
          <KpiCard label="Ready To Return" value={readyReturnCount} size="lg" onClick={onReadyReturnClick} />
          <KpiCard label="Wait List" value={waitlistCount} size="lg" onClick={onWaitlistClick} />
          <KpiCard label="Open Rental" value={openRentalCount} accent size="lg" onClick={onOpenRentalClick} />
          <KpiCard label="Breakdown" value={breakdownCount} danger size="lg" onClick={onBreakdownClick} />
          {isSaving && <span className="self-center text-xs text-[var(--color-neutral-500)] animate-pulse">Saving…</span>}
        </div>
      </div>
    </>
  );
}
