'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { CardSkeleton } from '@/components/ui/Skeleton';
import { CAR_DAY_LONG_MIN, CAR_DAY_SHORT_MAX, WEEKLY_TARGET_HOURS, type MonthToDate } from '@/lib/limousineMonthToDate';

const TH = 'border border-[var(--color-warm-border)] px-3 py-2.5 font-bold text-charcoal';
const TD = 'border border-[var(--color-warm-border)] px-3 py-2 tabular-nums';
const pct = (n: number) => `${n.toFixed(2)}%`;
const sgMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
const dateText = (ymd: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));
const monthText = (ym: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-01T00:00:00Z`));

/** Limousine → Analytics → Month-To-Date: job mix, GBCR driver utilisation
 *  (44-hour week, to the current day) and in-house car usage. */
export default function MonthToDateReport() {
  const thisMonth = sgMonth();
  const [month, setMonth] = useState(thisMonth);
  const query = useQuery<MonthToDate>({
    queryKey: ['limousine-analytics', 'month-to-date', month],
    queryFn: async () => {
      const res = await fetch(`/api/limousine/analytics/month-to-date?month=${encodeURIComponent(month)}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error ?? `Request failed (${res.status})`);
      return json.data;
    },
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
          <input type="month" aria-label="Report month" className="rounded-md border border-[var(--color-warm-border)] bg-white px-3 py-2 text-charcoal"
            value={month} max={thisMonth} onChange={(e) => { if (/^\d{4}-\d{2}$/.test(e.target.value)) setMonth(e.target.value); }} />
        </label>
        {d && (
          <p className="text-sm text-neutral-600" data-testid="lj-mtd-basis">
            {d.to ? <>
              {current ? 'Month-to-date' : monthText(d.month)}: {dateText(d.from)} – {dateText(d.to)} · {d.workingDays} working day{d.workingDays === 1 ? '' : 's'} (Mon–Fri, less public holidays)
              · Target {d.targetHours.toLocaleString('en-SG', { maximumFractionDigits: 1 })} hrs ({WEEKLY_TARGET_HOURS} hrs a week)
            </> : `${monthText(d.month)} has not started yet.`}
          </p>
        )}
      </div>

      {query.isPending ? <CardSkeleton count={2} />
        : query.isError ? <EmptyState tone="error" title="Couldn't load Month-To-Date analytics" description={query.error.message} action={<Button variant="secondary" onClick={() => query.refetch()}>Retry</Button>} />
        : d && (
          <div className="grid gap-4 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
            <div className="space-y-4">
              <section className="card overflow-hidden p-0">
                <h2 id="lj-mtd-mix" className="sr-only">Outsource / Inhouse</h2>
                <table aria-labelledby="lj-mtd-mix" className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-[var(--color-cream)]">
                      <th scope="col" className={`${TH} text-left`}>Outsource / Inhouse</th>
                      <th scope="col" className={`${TH} text-right`}>No of Jobs</th>
                      <th scope="col" className={`${TH} text-right`}>% of Jobs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.jobMix.map((r) => (
                      <tr key={r.key} className="bg-white">
                        <th scope="row" className={`${TD} text-left font-medium text-charcoal`}>{r.label}</th>
                        <td className={`${TD} text-right`}>{r.jobs}</td>
                        <td className={`${TD} text-right`}>{pct(r.percent)}</td>
                      </tr>
                    ))}
                    <tr className="bg-[var(--color-cream)] font-bold text-charcoal">
                      <th scope="row" className={`${TD} text-left`}>Grand Total</th>
                      <td className={`${TD} text-right`}>{d.totalJobs}</td>
                      <td className={`${TD} text-right`}>{d.totalJobs ? pct(100) : '—'}</td>
                    </tr>
                  </tbody>
                </table>
              </section>

              <section className="card overflow-hidden p-0">
                <h2 id="lj-mtd-drivers" className="sr-only">Driver (GBCR)</h2>
                <table aria-labelledby="lj-mtd-drivers" className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-[var(--color-cream)]">
                      <th scope="col" className={`${TH} text-left`}>Driver (GBCR)</th>
                      <th scope="col" className={`${TH} text-right`}>Hours</th>
                      <th scope="col" className={`${TH} text-right`}>{current ? 'Month-To-Date' : 'Month'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.drivers.length ? d.drivers.map((r) => (
                      <tr key={r.name} className="bg-white">
                        <th scope="row" className={`${TD} text-left font-medium text-charcoal`}>{r.name}</th>
                        <td className={`${TD} text-right text-neutral-600`}>{r.hours.toFixed(1)}</td>
                        <td className={`${TD} text-right font-semibold ${r.percent >= 100 ? 'text-[var(--color-success)]' : 'text-charcoal'}`}>{pct(r.percent)}</td>
                      </tr>
                    )) : <tr><td colSpan={3} className={`${TD} text-neutral-500`}>No drivers yet — add them under New Job → Driver Name.</td></tr>}
                  </tbody>
                </table>
              </section>
            </div>

            <section className="card overflow-hidden p-0">
              <h2 id="lj-mtd-cars" className="sr-only">Car usage</h2>
              <div className="overflow-x-auto">
                <table aria-labelledby="lj-mtd-cars" className="w-full min-w-[40rem] border-collapse text-sm">
                  <thead>
                    <tr className="bg-[var(--color-cream)]">
                      <th scope="col" className={`${TH} text-left`}>Car</th>
                      <th scope="col" className={`${TH} text-right`}>{current ? 'Month-To-Date' : 'Month'}</th>
                      <th scope="col" className={`${TH} text-right`}>&lt; {CAR_DAY_SHORT_MAX} Hours</th>
                      <th scope="col" className={`${TH} text-right`}>{CAR_DAY_SHORT_MAX}–{CAR_DAY_LONG_MIN} Hours</th>
                      <th scope="col" className={`${TH} text-right`}>&gt; {CAR_DAY_LONG_MIN} Hours</th>
                      <th scope="col" className={`${TH} text-right`}>Workshop</th>
                      <th scope="col" className={`${TH} text-right`}>Total Days</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.cars.length ? d.cars.map((r) => (
                      <tr key={r.plate} className="bg-white">
                        <th scope="row" className={`${TD} text-left font-medium text-charcoal`}>{r.label}</th>
                        <td className={`${TD} text-right font-semibold text-charcoal`}>{pct(r.percent)}</td>
                        <td className={`${TD} text-right`}>{r.short}</td>
                        <td className={`${TD} text-right`}>{r.medium}</td>
                        <td className={`${TD} text-right`}>{r.long}</td>
                        <td className={`${TD} text-right`}>{r.workshop || ''}</td>
                        <td className={`${TD} text-right font-semibold text-charcoal`}>{r.totalDays}</td>
                      </tr>
                    )) : <tr><td colSpan={7} className={`${TD} text-neutral-500`}>No in-house cars yet — add them under New Job → Vehicle.</td></tr>}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-[var(--color-warm-border)] px-4 py-2.5 text-xs text-neutral-500">
                A day counts in one hours band by the car&apos;s total job hours that day. Month-To-Date = days used ÷ working days. Workshop = working days in the workshop with no job.
              </p>
            </section>
          </div>
        )}
    </div>
  );
}
