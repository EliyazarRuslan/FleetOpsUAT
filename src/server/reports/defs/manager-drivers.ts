// Direct Manager — per-driver workload, outcomes and incentive earnings.
//
// Driver identity: the planner's pick_up_by is the assignment of record,
// falling back to the first CCR named on a workshop_scopes pair when the job
// was dispatched from the visit editor instead. Completion credit goes to
// completed_by, falling back to the assignment.
import type { ReportDef, ReportRange, ReportSheet } from '../types';
import { fmtDate, fmtDateTime, pct, round2 } from '../range';
import {
  RANGE_BASIS_NOTE,
  assignedDriver,
  completingDriver,
  driverKey,
  isCompleted,
  isOutstanding,
  loadJobs,
  scopeLabels,
  type JobRow,
} from '../jobs';
import { failedJobIds, loadFailures } from '../failures';
import { loadIncentives } from '../incentives';
import { byCountDesc, countBy } from '../aggregate';
import { cols } from '../sheets';
import { TOP_N, topNTitle } from '../viz';

const DRIVER_NOTE = `${RANGE_BASIS_NOTE} A driver is the job's pick-up driver, falling back to the first CCR dispatched on a workshop visit.`;

const JOB_COLUMNS = cols(
  ['driver', 'Driver'],
  ['jobDate', 'Job Date'],
  ['vehicleNumber', 'Vehicle'],
  ['company', 'Company'],
  ['scope', 'Job Scope'],
  ['status', 'Status'],
);

function jobRow(job: JobRow, driver: string): Record<string, unknown> {
  return {
    driver,
    jobDate: fmtDate(job.jobDate),
    vehicleNumber: job.vehicleNumber,
    company: job.company,
    scope: scopeLabels(job).join(' · '),
    status: job.status,
  };
}

/** A "count of jobs per driver" report — the shape four of these share. */
function driverCountReport(options: {
  key: string;
  label: string;
  description: string;
  countLabel: string;
  /** Which jobs count. */
  select: (jobs: readonly JobRow[], failedIds: Set<string>) => JobRow[];
  /** Which name the job is credited to. */
  credit: (job: JobRow) => string;
  /** Load failure data only when the selection needs it. */
  needsFailures?: boolean;
}): ReportDef {
  const { key, label, description, countLabel, select, credit, needsFailures } = options;
  return {
    key,
    group: 'manager',
    label,
    description,
    viz: {
      kpis: [
        { label: 'Drivers', sheet: 'By Driver', agg: 'count', format: 'int' },
        { label: countLabel, sheet: 'By Driver', agg: 'sum', column: 'jobs', format: 'int' },
      ],
      charts: [
        { type: 'hbar', title: topNTitle(`${countLabel} by Driver`), sheet: 'By Driver', x: 'driver', y: 'jobs', format: 'int', limit: TOP_N },
      ],
      tableSheet: 'Jobs',
    },
    async build(range: ReportRange) {
      const jobs = await loadJobs(range);
      const failedIds = needsFailures ? failedJobIds(await loadFailures(range, jobs)) : new Set<string>();
      const selected = select(jobs, failedIds);
      const counts = countBy(selected, (job) => driverKey(credit(job)));

      const sheets: ReportSheet[] = [
        {
          name: 'By Driver',
          note: DRIVER_NOTE,
          columns: cols(['driver', 'Driver'], ['jobs', countLabel]),
          rows: byCountDesc(counts).map(([driver, count]) => ({ driver, jobs: count })),
        },
        {
          name: 'Jobs',
          columns: JOB_COLUMNS,
          rows: selected.map((job) => jobRow(job, driverKey(credit(job)))),
        },
      ];
      return { sheets };
    },
  };
}

/** A "% of a driver's jobs that ended a certain way" report. */
function driverRateReport(options: {
  key: string;
  label: string;
  description: string;
  outcomeLabel: string;
  outcome: (job: JobRow, failedIds: Set<string>) => boolean;
  needsFailures?: boolean;
}): ReportDef {
  const { key, label, description, outcomeLabel, outcome, needsFailures } = options;
  return {
    key,
    group: 'manager',
    label,
    description,
    viz: {
      kpis: [
        { label: 'Drivers', sheet: 'By Driver', agg: 'count', format: 'int' },
        { label: 'Jobs Assigned', sheet: 'By Driver', agg: 'sum', column: 'jobs', format: 'int' },
        { label: outcomeLabel, sheet: 'By Driver', agg: 'sum', column: 'outcome', format: 'int' },
      ],
      charts: [
        { type: 'hbar', title: topNTitle(`${outcomeLabel} — Rate by Driver`), sheet: 'By Driver', x: 'driver', y: 'rate', format: 'pct', limit: TOP_N },
        { type: 'hbar', title: topNTitle('Jobs Assigned by Driver'), sheet: 'By Driver', x: 'driver', y: 'jobs', format: 'int', limit: TOP_N },
      ],
      tableSheet: 'By Driver',
    },
    async build(range: ReportRange) {
      const jobs = await loadJobs(range);
      const failedIds = needsFailures ? failedJobIds(await loadFailures(range, jobs)) : new Set<string>();
      const assigned = countBy(jobs, (job) => driverKey(assignedDriver(job)));
      const hits = countBy(
        jobs.filter((job) => outcome(job, failedIds)),
        (job) => driverKey(assignedDriver(job)),
      );

      const rows = [...assigned.entries()]
        .map(([driver, total]) => ({
          driver,
          jobs: total,
          outcome: hits.get(driver) ?? 0,
          rate: pct(hits.get(driver) ?? 0, total),
        }))
        .sort((a, b) => b.rate - a.rate || b.jobs - a.jobs || a.driver.localeCompare(b.driver));

      return {
        sheets: [
          {
            name: 'By Driver',
            note: DRIVER_NOTE,
            columns: cols(
              ['driver', 'Driver'],
              ['jobs', 'Jobs Assigned'],
              ['outcome', outcomeLabel],
              ['rate', 'Rate (%)'],
            ),
            rows,
          },
        ],
      };
    },
  };
}

export const MANAGER_DRIVER_REPORTS: ReportDef[] = [
  driverCountReport({
    key: 'jobs-by-driver',
    label: 'Jobs by Driver',
    description: 'How many jobs each driver was assigned in the range.',
    countLabel: 'Jobs Assigned',
    select: (jobs) => [...jobs],
    credit: assignedDriver,
  }),
  driverCountReport({
    key: 'completed-by-driver',
    label: 'Completed by Driver',
    description: 'Jobs each driver closed as COMPLETED.',
    countLabel: 'Jobs Completed',
    select: (jobs) => jobs.filter(isCompleted),
    credit: completingDriver,
  }),
  driverCountReport({
    key: 'outstanding-by-driver',
    label: 'Outstanding by Driver',
    description: 'Open jobs still sitting with each driver.',
    countLabel: 'Jobs Outstanding',
    select: (jobs, failedIds) => jobs.filter((job) => isOutstanding(job) && !failedIds.has(job.id)),
    credit: assignedDriver,
    needsFailures: true,
  }),
  driverCountReport({
    key: 'failed-by-driver',
    label: 'Failed by Driver',
    description: 'Jobs with a failed visit, counted against the assigned driver.',
    countLabel: 'Jobs Failed',
    select: (jobs, failedIds) => jobs.filter((job) => failedIds.has(job.id)),
    credit: assignedDriver,
    needsFailures: true,
  }),
  driverRateReport({
    key: 'driver-completion-percentage',
    label: 'Driver Completion Percentage',
    description: 'Share of each driver\'s assigned jobs that reached COMPLETED.',
    outcomeLabel: 'Jobs Completed',
    outcome: (job) => isCompleted(job),
  }),
  driverRateReport({
    key: 'driver-failure-percentage',
    label: 'Driver Failure Percentage',
    description: 'Share of each driver\'s assigned jobs that recorded a failure.',
    outcomeLabel: 'Jobs Failed',
    outcome: (job, failedIds) => failedIds.has(job.id),
    needsFailures: true,
  }),
  {
    key: 'driver-incentives-earned',
    group: 'manager',
    label: 'Driver Incentive Ledger Entries',
    description: 'Every ledger entry accrued in the range, per driver, with its status.',
    viz: {
      kpis: [
        { label: 'Drivers', sheet: 'By Driver', agg: 'count', format: 'int' },
        { label: 'Total Accrued', sheet: 'By Driver', agg: 'sum', column: 'total', format: 'sgd' },
        { label: 'Paid', sheet: 'By Driver', agg: 'sum', column: 'paid', format: 'sgd' },
        { label: 'Pending', sheet: 'By Driver', agg: 'sum', column: 'pending', format: 'sgd' },
      ],
      charts: [
        { type: 'hbar', title: topNTitle('Accrued by Driver'), sheet: 'By Driver', x: 'driver', y: 'total', format: 'sgd', limit: TOP_N },
      ],
      tableSheet: 'Entries',
    },
    async build(range) {
      const rows = await loadIncentives(range, 'earned');
      const drivers = [...new Set(rows.map((row) => row.driver || '(unnamed)'))].sort();

      return {
        sheets: [
          {
            name: 'By Driver',
            note: 'Read from the incentive ledger (fc_incentives), windowed on the accrual date (earned_at, falling back to created_at). Every status is included — see the Status column. Amounts are SGD.',
            columns: cols(
              ['driver', 'Driver'],
              ['entries', 'Entries'],
              ['total', 'Total (SGD)'],
              ['paid', 'Paid (SGD)'],
              ['approved', 'Approved (SGD)'],
              ['pending', 'Pending (SGD)'],
            ),
            rows: drivers
              .map((driver) => {
                const mine = rows.filter((row) => (row.driver || '(unnamed)') === driver);
                const total = (status?: string) =>
                  round2(mine.filter((row) => !status || row.status === status).reduce((sum, row) => sum + row.amount, 0));
                return {
                  driver,
                  entries: mine.length,
                  total: total(),
                  paid: total('PAID'),
                  approved: total('APPROVED'),
                  pending: total('PENDING'),
                };
              })
              .sort((a, b) => b.total - a.total || a.driver.localeCompare(b.driver)),
          },
          {
            name: 'Entries',
            columns: cols(
              ['earnedAt', 'Earned At'],
              ['driver', 'Driver'],
              ['role', 'Role'],
              ['jobType', 'Job Type'],
              ['amount', 'Amount (SGD)'],
              ['status', 'Status'],
              ['paidAt', 'Paid At'],
              ['jobId', 'Job'],
            ),
            rows: rows.map((row) => ({
              earnedAt: fmtDateTime(row.earnedAt),
              driver: row.driver,
              role: row.role,
              jobType: row.jobType,
              amount: round2(row.amount),
              status: row.status,
              paidAt: fmtDateTime(row.paidAt),
              jobId: row.jobId,
            })),
          },
        ],
      };
    },
  },
];
