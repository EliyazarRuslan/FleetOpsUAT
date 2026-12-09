'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { CardSkeleton } from '@/components/ui/Skeleton';
import { formatJobDate } from '@/lib/limousineTrip';
import { readCheckedJson, type ApiEnvelope } from '../_lib/limoFetch';
import { WEEKLY_TARGET_HOURS, type MonthToDate } from '@/lib/limousineMonthToDate';
import { CarUsageTable, DriverUtilisationTable, JobMixTable } from './MonthToDateTables';

const SG_YEAR_MONTH = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit' });
const MONTH_YEAR = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const TARGET_HOURS = new Intl.NumberFormat('en-SG', { maximumFractionDigits: 1 });
const sgMonth = () => SG_YEAR_MONTH.format(new Date()).slice(0, 7);
const dateText = formatJobDate;
const monthText = (ym: string) => MONTH_YEAR.format(new Date(`${ym}-01T00:00:00Z`));

/** The report's basis: the dates covered, working days and the hours target. */
function MonthToDateBasis({ d, current }: { d: MonthToDate; current: boolean }) {
  return (
    <p className="text-sm text-neutral-600" data-testid="lj-mtd-basis">
      {d.to ? <>
        {current ? 'Month-to-date' : monthText(d.month)}: {dateText(d.from)} – {dateText(d.to)} · {d.workingDays} working day{d.workingDays === 1 ? '' : 's'} (Mon–Fri, less public holidays)
        · Target {TARGET_HOURS.format(d.targetHours)} hrs ({WEEKLY_TARGET_HOURS} hrs a week)
      </> : `${monthText(d.month)} has not started yet.`}
    </p>
  );
}

async function fetchMonthToDate(month: string): Promise<MonthToDate> {
  const res = await fetch(`/api/limousine/analytics/month-to-date?month=${encodeURIComponent(month)}`);
  const json = await readCheckedJson<ApiEnvelope<MonthToDate>>(res, `Request failed (${res.status})`);
  if (!json.success) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json.data as MonthToDate;
}

/** Limousine → Analytics → Month-To-Date: job mix, GBCR driver utilisation
 *  (44-hour week, to the current day) and in-house car usage. */
export default function MonthToDateReport() {
  const thisMonth = sgMonth();
  const [month, setMonth] = useState(thisMonth);
  const query = useQuery<MonthToDate>({
    queryKey: ['limousine-analytics', 'month-to-date', month],
    queryFn: () => fetchMonthToDate(month),
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });
  const d = query.data;
  const current = month === thisMonth;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="flex items-center gap-2 text-sm font-medium text-neutral-700">
          Month
          <input type="month" aria-label="Report month" className="rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 py-2 text-ink"
            value={month} max={thisMonth} onChange={(e) => { if (/^\d{4}-\d{2}$/.test(e.target.value)) setMonth(e.target.value); }} />
        </label>
        {d && <MonthToDateBasis d={d} current={current} />}
      </div>

      {query.isPending ? <CardSkeleton count={2} />
        : query.isError ? <EmptyState tone="error" title="Couldn't load Month-To-Date analytics" description={query.error.message} action={<Button variant="secondary" onClick={() => query.refetch()}>Retry</Button>} />
        : d && (
          <div className="grid gap-4 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
            <div className="space-y-4">
              <JobMixTable d={d} />
              <DriverUtilisationTable d={d} current={current} />
            </div>

            <CarUsageTable d={d} current={current} />
          </div>
        )}
    </div>
  );
}
