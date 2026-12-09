'use client';

import type { MonthToDate } from '@/lib/limousineMonthToDate';
import { CAR_DAY_LONG_MIN, CAR_DAY_SHORT_MAX } from '@/lib/limousineMonthToDate';

const TH = 'border border-[var(--color-warm-border)] px-3 py-2.5 font-bold text-ink';
const TD = 'border border-[var(--color-warm-border)] px-3 py-2 tabular-nums';
const pct = (n: number) => `${n.toFixed(2)}%`;

/** Month-To-Date → Outsource / Inhouse job mix. */
export function JobMixTable({ d }: { d: MonthToDate }) {
  return (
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
            <tr key={r.key} className="bg-surface-raised">
              <th scope="row" className={`${TD} text-left font-medium text-ink`}>{r.label}</th>
              <td className={`${TD} text-right`}>{r.jobs}</td>
              <td className={`${TD} text-right`}>{pct(r.percent)}</td>
            </tr>
          ))}
          <tr className="bg-[var(--color-cream)] font-bold text-ink">
            <th scope="row" className={`${TD} text-left`}>Grand Total</th>
            <td className={`${TD} text-right`}>{d.totalJobs}</td>
            <td className={`${TD} text-right`}>{d.totalJobs ? pct(100) : '—'}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

/** Month-To-Date → GBCR driver hours against the target. */
export function DriverUtilisationTable({ d, current }: { d: MonthToDate; current: boolean }) {
  return (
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
            <tr key={r.name} className="bg-surface-raised">
              <th scope="row" className={`${TD} text-left font-medium text-ink`}>{r.name}</th>
              <td className={`${TD} text-right text-neutral-600`}>{r.hours.toFixed(1)}</td>
              <td className={`${TD} text-right font-semibold ${r.percent >= 100 ? 'text-[var(--status-success-fg)]' : 'text-ink'}`}>{pct(r.percent)}</td>
            </tr>
          )) : <tr><td colSpan={3} className={`${TD} text-neutral-500`}>No drivers yet — add them under New Job → Driver Name.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}

/** Month-To-Date → in-house car usage by hours band. */
export function CarUsageTable({ d, current }: { d: MonthToDate; current: boolean }) {
  return (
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
              <tr key={r.plate} className="bg-surface-raised">
                <th scope="row" className={`${TD} text-left font-medium text-ink`}>{r.label}</th>
                <td className={`${TD} text-right font-semibold text-ink`}>{pct(r.percent)}</td>
                <td className={`${TD} text-right`}>{r.short}</td>
                <td className={`${TD} text-right`}>{r.medium}</td>
                <td className={`${TD} text-right`}>{r.long}</td>
                <td className={`${TD} text-right`}>{r.workshop || ''}</td>
                <td className={`${TD} text-right font-semibold text-ink`}>{r.totalDays}</td>
              </tr>
            )) : <tr><td colSpan={7} className={`${TD} text-neutral-500`}>No in-house cars yet — add them under New Job → Vehicle.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="border-t border-[var(--color-warm-border)] px-4 py-2.5 text-xs text-neutral-500">
        A day counts in one hours band by the car&apos;s total job hours that day. Month-To-Date = days used ÷ working days. Workshop = working days in the workshop with no job.
      </p>
    </section>
  );
}
