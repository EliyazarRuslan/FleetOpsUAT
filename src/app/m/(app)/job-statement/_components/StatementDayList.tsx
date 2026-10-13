import { dayHeading, groupByDay } from '../_lib/period';
import { countedAllowance, rowKey, sgd, type StatementRow } from '../_lib/types';
import StatementRowCard from './StatementRowCard';

interface StatementDayListProps {
  rows: StatementRow[];
  today: string;
  /** Day scope is already one day — headers would only repeat the nav label. */
  grouped: boolean;
}

/**
 * Per-job cards under sticky day headers ("Today · 3 jobs · S$14.00"), newest
 * work day first — so a job finished this morning sits at the top of the
 * week/month the moment the statement opens.
 */
export default function StatementDayList({ rows, today, grouped }: StatementDayListProps) {
  if (!grouped) {
    return (
      <ul className="space-y-2.5">
        {rows.map((row) => <StatementRowCard key={rowKey(row)} row={row} />)}
      </ul>
    );
  }
  return (
    <div className="space-y-4">
      {groupByDay(rows).map((group) => {
        const jobs = group.rows.filter((r) => r.approvalStatus !== 'REJECTED').length;
        const total = group.rows.reduce((sum, r) => sum + countedAllowance(r), 0);
        const heading = group.day ? dayHeading(group.day, today) : 'Undated';
        return (
          <section key={group.day || 'undated'} aria-label={heading} className="space-y-2">
            <h2 className="sticky top-0 z-10 -mx-4 flex items-baseline justify-between bg-[var(--color-surface)]/95 px-4 py-1.5 backdrop-blur">
              <span className="text-xs font-bold uppercase tracking-label text-[var(--color-charcoal)]">{heading}</span>
              <span className="text-xs tabular-nums text-neutral-500">
                {jobs} job{jobs === 1 ? '' : 's'} · <span className="font-semibold text-[var(--color-charcoal)]">{sgd(total)}</span>
              </span>
            </h2>
            <ul className="space-y-2.5">
              {group.rows.map((row) => <StatementRowCard key={rowKey(row)} row={row} />)}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
