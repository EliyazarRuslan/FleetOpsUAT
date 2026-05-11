'use client';

import KpiCard from './KpiCard';
import { TIMED_SLOT_META } from '../_lib/constants';

interface SummaryStripProps {
  summary: { total: number; picCount: number; completed: number };
  completionPct: number;
  detail: { slots: Record<string, unknown[]> } | undefined;
  waitlistCount: number;
  breakdownCount: number;
  isSaving: boolean;
}

/** KPI rail rendered above the search bar. Two layouts share the same KpiCard. */
export default function SummaryStrip({ summary, completionPct, detail, waitlistCount, breakdownCount, isSaving }: SummaryStripProps) {
  return (
    <>
      {/* Narrow viewports (<md): responsive grid that expands from 2-up
          on phones to 3-up on sm. KpiCard labels already truncate, so
          cells flex without the "Waitlist" label clipping. md+ uses
          the horizontal rail below. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 md:hidden">
        <KpiCard label="Total Jobs" value={summary.total} />
        <KpiCard label="PICs" value={summary.picCount} />
        <KpiCard label="Ready" value={`${completionPct}%`} accent className="col-span-2 sm:col-span-1" />
        {detail && TIMED_SLOT_META.map((sm) => {
          const count = (detail.slots[sm.key] ?? []).length;
          return <KpiCard key={sm.key} label={sm.label} value={count} />;
        })}
        <KpiCard label="Waitlist" value={waitlistCount} />
        <KpiCard label="Breakdown" value={breakdownCount} />
        {isSaving && <span className="col-span-2 sm:col-span-3 text-center text-xs text-[var(--color-gb-ink-soft)] animate-pulse">Saving…</span>}
      </div>

      {/* md+: wrap onto multiple rows so dispatchers see every KPI without horizontal scroll */}
      <div className="hidden md:block">
        <div className="flex flex-wrap gap-2 pb-1">
          <KpiCard label="Total Jobs" value={summary.total} size="lg" />
          <KpiCard label="PICs" value={summary.picCount} size="lg" />
          <KpiCard label="Ready" value={`${completionPct}%`} accent size="lg" />
          {detail && TIMED_SLOT_META.map((sm) => {
            const count = (detail.slots[sm.key] ?? []).length;
            return <KpiCard key={sm.key} label={sm.label} value={count} size="lg" />;
          })}
          <KpiCard label="Wait List" value={waitlistCount} size="lg" />
          <KpiCard label="Breakdown" value={breakdownCount} size="lg" />
          {isSaving && <span className="self-center text-xs text-[var(--color-gb-ink-soft)] animate-pulse">Saving…</span>}
        </div>
      </div>
    </>
  );
}
