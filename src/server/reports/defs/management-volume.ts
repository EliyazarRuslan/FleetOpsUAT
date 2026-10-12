// Higher Management — headline job volume and the two ratios derived from it.
// Every definition here is a single number plus its month-by-month breakdown.
import type { ReportDef } from '../types';
import { fmtDate, fmtDateTime, monthKey, pct } from '../range';
import {
  RANGE_BASIS_NOTE,
  assignedDriver,
  isCancelled,
  isCompleted,
  isOutstanding,
  loadJobs,
  scopeLabels,
  type JobRow,
} from '../jobs';
import { failedJobIds, loadFailures } from '../failures';
import { loadMoves } from '../moves';
import { cols, jobsPerMonth, metricSheets } from '../sheets';
import { TOP_N, metricViz } from '../viz';

const FAILURE_BASIS_NOTE =
  'A job counts as failed when any workshop visit was ticked unsuccessful or the job carries a reasoned MARKED_FAILED action — fc_detailing_jobs has no FAILED status.';

function listRow(job: JobRow): Record<string, unknown> {
  return {
    jobDate: fmtDate(job.jobDate),
    timeSlot: job.timeSlot,
    vehicleNumber: job.vehicleNumber,
    company: job.company,
    scope: scopeLabels(job).join(' · '),
    status: job.status,
    assignedTo: assignedDriver(job),
    createdAt: fmtDateTime(job.createdAt),
  };
}

const LIST_COLUMNS = cols(
  ['jobDate', 'Job Date'],
  ['timeSlot', 'Slot'],
  ['vehicleNumber', 'Vehicle'],
  ['company', 'Company'],
  ['scope', 'Job Scope'],
  ['status', 'Status'],
  ['assignedTo', 'Assigned To'],
  ['createdAt', 'Created At'],
);

export const MANAGEMENT_VOLUME_REPORTS: ReportDef[] = [
  {
    key: 'total-jobs-created',
    group: 'management',
    label: 'Total Jobs Scheduled',
    description: 'Every planner job scheduled in the range, with a month-by-month split.',
    viz: metricViz({
      // Planner date, not created_at — the Management Dashboard's "Jobs created" counts by created_at.
      label: 'Jobs Scheduled (planner date)',
      trendTitle: 'Jobs Scheduled by Month',
      format: 'int',
      trend: 'bar',
      tableSheet: 'Jobs',
    }),
    async build(range) {
      const jobs = await loadJobs(range);
      return {
        sheets: [
          ...metricSheets({
            metric: 'Total jobs created',
            value: jobs.length,
            range,
            note: RANGE_BASIS_NOTE,
            byMonth: jobsPerMonth(jobs, () => true),
            monthValueLabel: 'Jobs Created',
          }),
          { name: 'Jobs', columns: LIST_COLUMNS, rows: jobs.map(listRow) },
        ],
      };
    },
  },
  {
    key: 'total-jobs-completed',
    group: 'management',
    label: 'Total Jobs Completed',
    description: 'Jobs that reached COMPLETED, counted against their planner date.',
    viz: metricViz({
      label: 'Jobs Completed',
      trendTitle: 'Jobs Completed by Month',
      format: 'int',
      trend: 'bar',
      tableSheet: 'Completed Jobs',
    }),
    async build(range) {
      const jobs = await loadJobs(range);
      const completed = jobs.filter(isCompleted);
      return {
        sheets: [
          ...metricSheets({
            metric: 'Total jobs completed',
            value: completed.length,
            range,
            note: RANGE_BASIS_NOTE,
            byMonth: jobsPerMonth(jobs, isCompleted),
            monthValueLabel: 'Jobs Completed',
          }),
          { name: 'Completed Jobs', columns: LIST_COLUMNS, rows: completed.map(listRow) },
        ],
      };
    },
  },
  {
    key: 'total-jobs-failed',
    group: 'management',
    label: 'Total Jobs Failed',
    description: 'Month-by-month count of jobs with at least one unsuccessful workshop visit or a MARKED_FAILED action.',
    viz: metricViz({
      label: 'Jobs Failed',
      trendTitle: 'Jobs Failed by Month',
      format: 'int',
      trend: 'bar',
      tableSheet: 'Failed Jobs',
    }),
    async build(range) {
      const jobs = await loadJobs(range);
      const failures = await loadFailures(range, jobs);
      const failedIds = failedJobIds(failures);
      const failed = jobs.filter((job) => failedIds.has(job.id));
      return {
        sheets: [
          ...metricSheets({
            metric: 'Total jobs failed',
            value: failed.length,
            range,
            note: `${RANGE_BASIS_NOTE} ${FAILURE_BASIS_NOTE}`,
            byMonth: jobsPerMonth(jobs, (job) => failedIds.has(job.id)),
            monthValueLabel: 'Jobs Failed',
          }),
          { name: 'Failed Jobs', columns: LIST_COLUMNS, rows: failed.map(listRow) },
        ],
      };
    },
  },
  {
    key: 'total-jobs-rescheduled',
    group: 'management',
    label: 'Total Jobs Rescheduled',
    description: 'Jobs moved at least once, plus every individual schedule hop and its reason.',
    viz: metricViz({
      label: 'Jobs Rescheduled',
      trendTitle: 'Jobs Rescheduled by Month',
      format: 'int',
      trend: 'bar',
      tableSheet: 'Moves',
      extraKpis: [{ label: 'Schedule Hops', sheet: 'Moves', agg: 'count', format: 'int' }],
      extraCharts: [
        { type: 'hbar', title: 'Why Jobs Moved', sheet: 'By Reason', x: 'reason', y: 'hops', format: 'int', limit: TOP_N },
      ],
    }),
    async build(range) {
      const [jobs, moves] = await Promise.all([loadJobs(range), loadMoves(range)]);
      const movedIds = new Set(moves.map((move) => move.jobId));
      const byMonth = jobsPerMonth(jobs, (job) => movedIds.has(job.id));

      return {
        sheets: [
          ...metricSheets({
            metric: 'Jobs rescheduled at least once',
            value: movedIds.size,
            range,
            note: `${RANGE_BASIS_NOTE} A job counts once no matter how many times it moved; the Moves sheet lists every hop.`,
            byMonth,
            monthValueLabel: 'Jobs Rescheduled',
          }),
          {
            name: 'Moves',
            columns: cols(
              ['at', 'Moved At'],
              ['vehicleNumber', 'Vehicle'],
              ['company', 'Company'],
              ['fromDate', 'From Date'],
              ['fromSlot', 'From Slot'],
              ['toDate', 'To Date'],
              ['toSlot', 'To Slot'],
              ['reasonLabel', 'Reason'],
              ['movedBy', 'Moved By'],
            ),
            rows: moves.map((move) => ({
              at: fmtDateTime(move.at),
              vehicleNumber: move.vehicleNumber,
              company: move.company,
              fromDate: fmtDate(move.fromDate),
              fromSlot: move.fromSlot,
              toDate: fmtDate(move.toDate),
              toSlot: move.toSlot,
              reasonLabel: move.reasonLabel,
              movedBy: move.movedBy,
            })),
          },
          {
            name: 'By Reason',
            columns: cols(['reason', 'Reason'], ['hops', 'Schedule Hops']),
            rows: [...countReasons(moves.map((move) => move.reasonLabel))].map(([reason, hops]) => ({ reason, hops })),
          },
        ],
      };
    },
  },
  {
    key: 'total-jobs-outstanding',
    group: 'management',
    label: 'Total Jobs Outstanding',
    description: 'Month-by-month count of jobs still open right now — not completed, not cancelled, no failure recorded.',
    viz: metricViz({
      label: 'Jobs Outstanding',
      trendTitle: 'Jobs Outstanding by Month',
      format: 'int',
      trend: 'bar',
      tableSheet: 'Outstanding Jobs',
    }),
    async build(range) {
      const jobs = await loadJobs(range);
      const failures = await loadFailures(range, jobs);
      const failedIds = failedJobIds(failures);
      const open = (job: JobRow) => isOutstanding(job) && !failedIds.has(job.id);
      const outstanding = jobs.filter(open);
      return {
        sheets: [
          ...metricSheets({
            metric: 'Total jobs outstanding',
            value: outstanding.length,
            range,
            note: `${RANGE_BASIS_NOTE} Status is read as of the moment this file was generated.`,
            byMonth: jobsPerMonth(jobs, open),
            monthValueLabel: 'Jobs Outstanding',
          }),
          { name: 'Outstanding Jobs', columns: LIST_COLUMNS, rows: outstanding.map(listRow) },
        ],
      };
    },
  },
  {
    key: 'completion-percentage',
    group: 'management',
    label: 'Completion Percentage',
    description: 'Completed jobs as a share of all jobs in the range.',
    // The Breakdown sheet carries an "All jobs" total row alongside its parts,
    // so it is a bar chart, not a donut — the slices would not sum to the whole.
    viz: metricViz({
      // Cancelled stay in the denominator here; the dashboard's "Jobs closed %" drops them.
      label: 'Completion Rate (cancelled included)',
      trendTitle: 'Completion Rate by Month',
      format: 'pct',
      tableSheet: 'Breakdown',
      extraCharts: [
        { type: 'bar', title: 'Jobs by Outcome', sheet: 'Breakdown', x: 'bucket', y: 'jobs', format: 'int' },
      ],
    }),
    async build(range) {
      const jobs = await loadJobs(range);
      const completed = jobs.filter(isCompleted).length;
      return {
        sheets: [
          ...metricSheets({
            metric: 'Completion rate (%)',
            value: pct(completed, jobs.length),
            range,
            note: `${RANGE_BASIS_NOTE} Cancelled jobs stay in the denominator.`,
            byMonth: ratePerMonth(jobs, isCompleted),
            monthValueLabel: 'Completion Rate (%)',
          }),
          {
            name: 'Breakdown',
            columns: cols(['bucket', 'Bucket'], ['jobs', 'Jobs'], ['share', 'Share (%)']),
            rows: [
              { bucket: 'Completed', jobs: completed, share: pct(completed, jobs.length) },
              {
                bucket: 'Cancelled',
                jobs: jobs.filter(isCancelled).length,
                share: pct(jobs.filter(isCancelled).length, jobs.length),
              },
              {
                bucket: 'Still open',
                jobs: jobs.filter(isOutstanding).length,
                share: pct(jobs.filter(isOutstanding).length, jobs.length),
              },
              { bucket: 'All jobs', jobs: jobs.length, share: pct(jobs.length, jobs.length) },
            ],
          },
        ],
      };
    },
  },
  {
    key: 'failure-percentage',
    group: 'management',
    label: 'Failure Percentage',
    description: 'Failed jobs as a share of all jobs in the range.',
    viz: metricViz({
      label: 'Failure Rate',
      trendTitle: 'Failure Rate by Month',
      format: 'pct',
      tableSheet: 'Failure Entries',
      extraKpis: [{ label: 'Failure Entries', sheet: 'Failure Entries', agg: 'count', format: 'int' }],
      extraCharts: [
        { type: 'bar', title: 'Jobs by Outcome', sheet: 'Breakdown', x: 'bucket', y: 'jobs', format: 'int' },
      ],
    }),
    async build(range) {
      const jobs = await loadJobs(range);
      const failures = await loadFailures(range, jobs);
      const failedIds = failedJobIds(failures);
      const failed = (job: JobRow) => failedIds.has(job.id);
      return {
        sheets: [
          ...metricSheets({
            metric: 'Failure rate (%)',
            value: pct(jobs.filter(failed).length, jobs.length),
            range,
            note: `${RANGE_BASIS_NOTE} ${FAILURE_BASIS_NOTE}`,
            byMonth: ratePerMonth(jobs, failed),
            monthValueLabel: 'Failure Rate (%)',
          }),
          {
            name: 'Breakdown',
            columns: cols(['bucket', 'Bucket'], ['jobs', 'Jobs'], ['share', 'Share (%)']),
            rows: [
              { bucket: 'Failed at least once', jobs: jobs.filter(failed).length, share: pct(jobs.filter(failed).length, jobs.length) },
              { bucket: 'Never failed', jobs: jobs.length - jobs.filter(failed).length, share: pct(jobs.length - jobs.filter(failed).length, jobs.length) },
              { bucket: 'All jobs', jobs: jobs.length, share: pct(jobs.length, jobs.length) },
            ],
          },
          {
            name: 'Failure Entries',
            columns: cols(
              ['at', 'Failed At'],
              ['vehicleNumber', 'Vehicle'],
              ['company', 'Company'],
              ['scope', 'Scope'],
              ['person', 'CCR / Actor'],
              ['reason', 'Reason'],
              ['source', 'Source'],
            ),
            rows: failures.map((failure) => ({
              at: fmtDateTime(failure.at),
              vehicleNumber: failure.vehicleNumber,
              company: failure.company,
              scope: failure.scope,
              person: failure.person,
              reason: failure.reason,
              source: failure.source,
            })),
          },
        ],
      };
    },
  },
];

/** Share (%) of jobs matching `predicate`, per month of job_date. */
function ratePerMonth(jobs: readonly JobRow[], predicate: (job: JobRow) => boolean): Map<string, number> {
  const totals = new Map<string, number>();
  const hits = new Map<string, number>();
  for (const job of jobs) {
    const key = monthKey(job.jobDate);
    totals.set(key, (totals.get(key) ?? 0) + 1);
    if (predicate(job)) hits.set(key, (hits.get(key) ?? 0) + 1);
  }
  const out = new Map<string, number>();
  for (const [month, total] of totals) out.set(month, pct(hits.get(month) ?? 0, total));
  return out;
}

function countReasons(labels: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const label of labels) out.set(label, (out.get(label) ?? 0) + 1);
  return new Map([...out.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}
