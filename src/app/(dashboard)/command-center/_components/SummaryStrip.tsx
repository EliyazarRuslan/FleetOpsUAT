'use client';

import KpiCard from './KpiCard';
import { TIMED_SLOT_META } from '../_lib/constants';

interface SummaryStripProps {
  summary: { total: number; picCount: number; completed: number };
  detail: { slots: Record<string, unknown[]> } | undefined;
  waitlistCount: number;
  breakdownCount: number;
  isSaving: boolean;
  onBreakdownClick?: () => void;
}

/** KPI rail rendered above the search bar. Two layouts share the same KpiCard. */
export default function SummaryStrip({ summary, detail, waitlistCount, breakdownCount, isSaving, onBreakdownClick }: SummaryStripProps) {
  const openRentalCount = (detail?.slots.RETURNS ?? []).length;
  return (
    <>
      {/* Narrow viewports (<md): responsive grid that expands from 2-up
          on phones to 3-up on sm. KpiCard labels already truncate, so
          cells flex without the "Waitlist" label clipping. md+ uses
          the horizontal rail below. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 md:hidden">
        <KpiCard label="Total Jobs" value={summary.total} />
        <KpiCard label="PICs" value={summary.picCount} />
        {detail && TIMED_SLOT_META.map((sm) => {
          const count = (detail.slots[sm.key] ?? []).length;
          return <KpiCard key={sm.key} label={sm.label} value={count} />;
        })}
        <KpiCard label="Waitlist" value={waitlistCount} />
        <KpiCard label="Open Rental" value={openRentalCount} accent />
        <KpiCard label="Breakdown" value={breakdownCount} danger onClick={onBreakdownClick} />
        {isSaving && <span className="col-span-2 sm:col-span-3 text-center text-xs text-[var(--color-gb-ink-soft)] animate-pulse">Saving…</span>}
      </div>

      {/* md+: wrap onto multiple rows so dispatchers see every KPI without horizontal scroll */}
      <div className="hidden md:block">
        <div className="flex flex-wrap gap-2 pb-1">
          <KpiCard label="Total Jobs" value={summary.total} size="lg" />
          <KpiCard label="PICs" value={summary.picCount} size="lg" />
          {detail && TIMED_SLOT_META.map((sm) => {
            const count = (detail.slots[sm.key] ?? []).length;
            return <KpiCard key={sm.key} label={sm.label} value={count} size="lg" />;
          })}
          <KpiCard label="Wait List" value={waitlistCount} size="lg" />
          <KpiCard label="Open Rental" value={openRentalCount} accent size="lg" />
          <KpiCard label="Breakdown" value={breakdownCount} danger size="lg" onClick={onBreakdownClick} />
          {isSaving && <span className="self-center text-xs text-[var(--color-gb-ink-soft)] animate-pulse">Saving…</span>}
        </div>
      </div>
    </>
  );
}
