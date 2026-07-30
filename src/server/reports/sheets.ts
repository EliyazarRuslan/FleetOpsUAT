// Sheet-shaping helpers shared by the report builders.
import type { ReportColumn, ReportRange, ReportSheet } from './types';
import { fmtDate, fmtMonth, monthKey, monthsInRange } from './range';
import type { JobRow } from './jobs';

export function cols(...pairs: Array<[string, string]>): ReportColumn[] {
  return pairs.map(([key, label]) => ({ key, label }));
}

const SUMMARY_COLUMNS = cols(
  ['metric', 'Metric'],
  ['value', 'Value'],
  ['from', 'Range From'],
  ['to', 'Range To'],
);

const MONTH_COLUMNS = cols(['month', 'Month'], ['value', 'Value']);

/**
 * The shape every single-number report shares: a one-row Summary sheet with
 * the headline figure, plus a By Month sheet so the number can be read as a
 * trend without downloading a second report.
 */
export function metricSheets(options: {
  metric: string;
  value: number;
  range: ReportRange;
  note?: string;
  /** Value per yyyy-mm month. Months with no data render as 0. */
  byMonth: Map<string, number>;
  monthValueLabel: string;
}): ReportSheet[] {
  const { metric, value, range, note, byMonth, monthValueLabel } = options;
  return [
    {
      name: 'Summary',
      note,
      columns: SUMMARY_COLUMNS,
      rows: [{ metric, value, from: fmtDate(range.from), to: fmtDate(range.to) }],
    },
    {
      name: 'By Month',
      columns: [MONTH_COLUMNS[0], { key: 'value', label: monthValueLabel }],
      rows: monthsInRange(range).map((month) => ({
        month: fmtMonth(month),
        value: byMonth.get(month) ?? 0,
      })),
    },
  ];
}

/** Count of jobs matching `predicate`, bucketed by the month of job_date. */
export function jobsPerMonth(jobs: readonly JobRow[], predicate: (job: JobRow) => boolean): Map<string, number> {
  const out = new Map<string, number>();
  for (const job of jobs) {
    if (!predicate(job)) continue;
    const key = monthKey(job.jobDate);
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}
