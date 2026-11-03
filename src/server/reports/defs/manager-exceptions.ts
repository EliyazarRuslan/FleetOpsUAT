// Direct Manager — the exception queues: what failed, and what is ageing.
import type { ReportDef } from '../types';
import { SLOT_LABELS } from '@/lib/detailingSlots';
import { daysBetweenIso, fmtDate, fmtDateTime, pct, todayIso } from '../range';
import {
  RANGE_BASIS_NOTE,
  assignedDriver,
  companyKey,
  isOutstanding,
  loadJobs,
  scopeLabels,
  type JobRow,
} from '../jobs';
import { failedJobIds, loadFailures, type FailureRecord } from '../failures';
import { byCountDesc, countBy } from '../aggregate';
import { cols } from '../sheets';
import { TOP_N, statChart } from '../viz';

const FAILURE_NOTE = `${RANGE_BASIS_NOTE} There is no FAILED job status — a failure is an unsuccessful workshop visit (workshop_scopes.failures) or a reasoned MARKED_FAILED job action.`;

const OUTSTANDING_COLUMNS = cols(
  ['jobDate', 'Job Date'],
  ['slot', 'Slot'],
  ['vehicleNumber', 'Vehicle'],
  ['company', 'Company'],
  ['scope', 'Job Scope'],
  ['status', 'Status'],
  ['assignedTo', 'Assigned To'],
  ['daysOpen', 'Days Open'],
);

function outstandingRow(job: JobRow, today: string): Record<string, unknown> {
  return {
    jobDate: fmtDate(job.jobDate),
    slot: SLOT_LABELS[job.timeSlot] ?? job.timeSlot,
    vehicleNumber: job.vehicleNumber,
    company: job.company,
    scope: scopeLabels(job).join(' · '),
    status: job.status,
    assignedTo: assignedDriver(job),
    daysOpen: Math.max(0, daysBetweenIso(job.jobDate, today)),
  };
}

function failureRow(failure: FailureRecord): Record<string, unknown> {
  return {
    at: fmtDateTime(failure.at),
    jobDate: fmtDate(failure.jobDate),
    vehicleNumber: failure.vehicleNumber,
    company: failure.company,
    workshop: failure.workshop,
    scope: failure.scope,
    person: failure.person,
    reason: failure.reason,
    source: failure.source,
  };
}

const FAILURE_COLUMNS = cols(
  ['at', 'Failed At'],
  ['jobDate', 'Job Date'],
  ['vehicleNumber', 'Vehicle'],
  ['company', 'Company'],
  ['workshop', 'Workshop'],
  ['scope', 'Scope'],
  ['person', 'CCR / Actor'],
  ['reason', 'Reason'],
  ['source', 'Source'],
);

export const MANAGER_EXCEPTION_REPORTS: ReportDef[] = [
  {
    key: 'total-failed-jobs',
    group: 'manager',
    label: 'Failed Jobs with Reasons',
    description: 'Every failed job with each recorded failure and its reason.',
    viz: {
      kpis: [
        { label: 'Jobs with a Failure', sheet: 'Failed Jobs', agg: 'count', format: 'int' },
        { label: 'Failure Entries', sheet: 'Failure Entries', agg: 'count', format: 'int' },
      ],
      charts: [
        { type: 'hbar', title: 'Failures per Job', sheet: 'Failed Jobs', x: 'vehicleNumber', y: 'failures', format: 'int', limit: TOP_N },
        statChart('Summary', 'Summary'),
      ],
      tableSheet: 'Failed Jobs',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const failures = await loadFailures(range, jobs);
      const failedIds = failedJobIds(failures);
      const failed = jobs.filter((job) => failedIds.has(job.id));

      return {
        sheets: [
          {
            name: 'Failed Jobs',
            note: FAILURE_NOTE,
            columns: cols(
              ['jobDate', 'Job Date'],
              ['vehicleNumber', 'Vehicle'],
              ['company', 'Company'],
              ['scope', 'Job Scope'],
              ['status', 'Current Status'],
              ['assignedTo', 'Assigned To'],
              ['failures', 'Failure Count'],
              ['reasons', 'Reasons'],
            ),
            rows: failed.map((job) => {
              const mine = failures.filter((failure) => failure.jobId === job.id);
              return {
                jobDate: fmtDate(job.jobDate),
                vehicleNumber: job.vehicleNumber,
                company: job.company,
                scope: scopeLabels(job).join(' · '),
                status: job.status,
                assignedTo: assignedDriver(job),
                failures: mine.length,
                reasons: [...new Set(mine.map((failure) => failure.reason))].join(' · '),
              };
            }),
          },
          { name: 'Failure Entries', columns: FAILURE_COLUMNS, rows: failures.map(failureRow) },
          {
            name: 'Summary',
            columns: cols(['metric', 'Metric'], ['value', 'Value']),
            rows: [
              { metric: 'Jobs in range', value: jobs.length },
              { metric: 'Jobs with a failure', value: failed.length },
              { metric: 'Failure entries recorded', value: failures.length },
              { metric: 'Failure rate (%)', value: pct(failed.length, jobs.length) },
            ],
          },
        ],
      };
    },
  },
  {
    key: 'failed-by-company',
    group: 'manager',
    label: 'Failed by Company',
    description: 'Which customers see the most failed visits.',
    viz: {
      kpis: [
        { label: 'Companies with a Failure', sheet: 'By Company', agg: 'count', format: 'int' },
        { label: 'Jobs Failed', sheet: 'By Company', agg: 'sum', column: 'failed', format: 'int' },
        { label: 'Failure Entries', sheet: 'By Company', agg: 'sum', column: 'entries', format: 'int' },
      ],
      charts: [
        { type: 'hbar', title: 'Jobs Failed by Company', sheet: 'By Company', x: 'company', y: 'failed', format: 'int', limit: TOP_N },
        { type: 'hbar', title: 'Failure Rate by Company', sheet: 'By Company', x: 'company', y: 'rate', format: 'pct', limit: TOP_N },
      ],
      tableSheet: 'By Company',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const failures = await loadFailures(range, jobs);
      const failedIds = failedJobIds(failures);
      const totals = countBy(jobs, companyKey);
      const failedPerCompany = countBy(jobs.filter((job) => failedIds.has(job.id)), companyKey);

      return {
        sheets: [
          {
            name: 'By Company',
            note: FAILURE_NOTE,
            columns: cols(
              ['company', 'Company'],
              ['jobs', 'Jobs'],
              ['failed', 'Jobs Failed'],
              ['rate', 'Failure Rate (%)'],
              ['entries', 'Failure Entries'],
            ),
            rows: byCountDesc(failedPerCompany).map(([company, failed]) => ({
              company,
              jobs: totals.get(company) ?? 0,
              failed,
              rate: pct(failed, totals.get(company) ?? 0),
              entries: failures.filter((failure) => (failure.company || '(no company)') === company).length,
            })),
          },
        ],
      };
    },
  },
  {
    key: 'failure-reasons',
    group: 'manager',
    label: 'Failure Reasons',
    description: 'Every distinct failure reason and how often it was given.',
    viz: {
      kpis: [
        { label: 'Distinct Reasons', sheet: 'By Reason', agg: 'count', format: 'int' },
        { label: 'Failure Entries', sheet: 'Failure Entries', agg: 'count', format: 'int' },
      ],
      charts: [
        { type: 'hbar', title: 'Most Common Failure Reasons', sheet: 'By Reason', x: 'reason', y: 'count', format: 'int', limit: TOP_N },
      ],
      tableSheet: 'Failure Entries',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const failures = await loadFailures(range, jobs);
      const counts = countBy(failures, (failure) => failure.reason);

      return {
        sheets: [
          {
            name: 'By Reason',
            note: `${FAILURE_NOTE} Legacy entries recorded before the reason field became mandatory are grouped under "(no reason recorded)".`,
            columns: cols(
              ['reason', 'Reason'],
              ['count', 'Times Recorded'],
              ['share', 'Share (%)'],
              ['jobs', 'Distinct Jobs'],
            ),
            rows: byCountDesc(counts).map(([reason, count]) => ({
              reason,
              count,
              share: pct(count, failures.length),
              jobs: new Set(failures.flatMap((failure) => (failure.reason === reason ? [failure.jobId] : []))).size,
            })),
          },
          { name: 'Failure Entries', columns: FAILURE_COLUMNS, rows: failures.map(failureRow) },
        ],
      };
    },
  },
  {
    key: 'total-outstanding-jobs',
    group: 'manager',
    label: 'Outstanding Jobs with Days Open',
    description: 'Every job still open, with how long it has been waiting.',
    viz: {
      kpis: [{ label: 'Outstanding Jobs', sheet: 'Outstanding', agg: 'count', format: 'int' }],
      charts: [
        { type: 'donut', title: 'Outstanding by Status', sheet: 'By Status', x: 'status', y: 'jobs', format: 'int', limit: 6 },
      ],
      tableSheet: 'Outstanding',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const failures = await loadFailures(range, jobs);
      const failedIds = failedJobIds(failures);
      const today = todayIso();
      const outstanding = jobs.filter((job) => isOutstanding(job) && !failedIds.has(job.id));

      return {
        sheets: [
          {
            name: 'Outstanding',
            note: `${RANGE_BASIS_NOTE} "Days open" is measured from the scheduled job date to ${fmtDate(today)}.`,
            columns: OUTSTANDING_COLUMNS,
            rows: outstanding.map((job) => outstandingRow(job, today)),
          },
          {
            name: 'By Status',
            columns: cols(['status', 'Status'], ['jobs', 'Jobs']),
            rows: byCountDesc(countBy(outstanding, (job) => job.status || '(no status)')).map(([status, count]) => ({
              status,
              jobs: count,
            })),
          },
        ],
      };
    },
  },
  {
    key: 'oldest-outstanding-jobs',
    group: 'manager',
    label: 'Oldest Outstanding Jobs',
    description: 'The 50 open jobs that have been waiting longest.',
    // An ageing queue read row by row — the ranking *is* the table, so the
    // dashboard is the KPI row over it rather than a chart of 50 bars.
    viz: {
      kpis: [
        { label: 'Jobs Listed', sheet: 'Oldest 50', agg: 'count', format: 'int' },
        { label: 'Longest Wait (Days)', sheet: 'Oldest 50', agg: 'first', column: 'daysOpen', format: 'int' },
      ],
      charts: [],
      tableSheet: 'Oldest 50',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const failures = await loadFailures(range, jobs);
      const failedIds = failedJobIds(failures);
      const today = todayIso();
      const outstanding = jobs
        .filter((job) => isOutstanding(job) && !failedIds.has(job.id))
        .sort((a, b) => a.jobDate.localeCompare(b.jobDate))
        .slice(0, 50);

      return {
        sheets: [
          {
            name: 'Oldest 50',
            note: `${RANGE_BASIS_NOTE} "Days open" is measured from the scheduled job date to ${fmtDate(today)}.`,
            columns: [...OUTSTANDING_COLUMNS, { key: 'createdAt', label: 'Created At' }],
            rows: outstanding.map((job) => ({
              ...outstandingRow(job, today),
              createdAt: fmtDateTime(job.createdAt),
            })),
          },
        ],
      };
    },
  },
];
