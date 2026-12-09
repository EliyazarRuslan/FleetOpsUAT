'use client';

import EmptyState from '@/components/ui/EmptyState';
import type { MonthlyHours } from '@/lib/limousineAnalytics';
import { MONTHS } from '../_lib/analyticsView';

/** Driver / Car hours for one year: a row per name, a column per month, then the total. */
export default function HoursTable({ rows, year, noun }: { rows: MonthlyHours[]; year: number; noun: string }) {
  const matching = rows.filter((row) => row.month.startsWith(`${year}-`));
  const names = Array.from(new Set(matching.map((row) => row.name)))
    .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));

  if (!names.length) {
    return <EmptyState bare title={`No completed ${noun} hours for ${year}`} description="Completed jobs with a recorded start and end time will appear here." />;
  }

  const hoursFor = (name: string, month: string) => matching
    .filter((row) => row.name === name && row.month === month)
    .reduce((sum, row) => sum + row.hours, 0);

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[900px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-[var(--color-warm-border)] bg-[var(--color-cream)]">
            <th scope="col" className="sticky left-0 bg-[var(--color-cream)] px-4 py-3 font-semibold text-ink">{noun}</th>
            {MONTHS.map((month) => <th scope="col" key={month} className="px-3 py-3 text-right font-semibold text-ink">{month}</th>)}
            <th scope="col" className="px-4 py-3 text-right font-semibold text-ink">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {names.map((name) => {
            const monthHours = MONTHS.map((_, index) => hoursFor(name, `${year}-${String(index + 1).padStart(2, '0')}`));
            const total = monthHours.reduce((sum, hours) => sum + hours, 0);
            return (
              <tr key={name} className="hover:bg-[var(--color-muted-bg)]">
                <th scope="row" className="sticky left-0 bg-surface-raised px-4 py-3 font-medium text-ink">{name}</th>
                {monthHours.map((hours, index) => <td key={MONTHS[index]} className="px-3 py-3 text-right tabular-nums text-neutral-700">{hours ? hours.toFixed(1) : '—'}</td>)}
                <td className="px-4 py-3 text-right font-semibold tabular-nums text-ink">{total.toFixed(1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
