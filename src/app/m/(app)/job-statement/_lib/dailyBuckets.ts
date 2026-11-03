import type { ColumnDatum } from '@/components/charts/ColumnChart';
import { eachDay, type Period } from './period';
import type { StatementRow } from './types';

/** Bucket non-rejected claims per WORK day; zero-fill so the axis shows the whole period. */
export function dailyBuckets(rows: StatementRow[], period: Period): ColumnDatum[] {
  const byDay = new Map<string, { trip: number; major: number }>(
    eachDay(period.from, period.to).map((d) => [d, { trip: 0, major: 0 }]),
  );
  for (const row of rows) {
    if (row.approvalStatus === 'REJECTED') continue;
    const bucket = row.workDate === null ? undefined : byDay.get(row.workDate);
    if (!bucket) continue;
    bucket.major += row.majorClaimAmount;
    bucket.trip += Math.max(0, row.tripAllowanceTotal - row.majorClaimAmount);
  }
  return [...byDay.entries()].map(([label, values]) => ({ label, values }));
}
