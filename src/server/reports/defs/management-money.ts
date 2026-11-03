// Higher Management — incentive spend and the combined monthly trend sheet.
// Amounts are SGD (DECIMAL(12,2) convention — never cents).
import type { ReportDef } from '../types';
import { fmtDate, fmtDateTime, fmtMonth, median, monthKey, monthsInRange, round2 } from '../range';
import {
  RANGE_BASIS_NOTE,
  completionHours,
  hasReplacement,
  isCompleted,
  loadJobs,
  type JobRow,
} from '../jobs';
import { failedJobIds, loadFailures } from '../failures';
import { loadIncentives, type IncentiveRow } from '../incentives';
import { cols, metricSheets } from '../sheets';
import { TOP_N, metricViz, statChart } from '../viz';

const LEDGER_NOTE =
  'Read from the incentive ledger (fc_incentives). Amounts are SGD.';

const PAID_NOTE = `${LEDGER_NOTE} Only rows with status PAID are counted, windowed on their paid_at date.`;
const EARNED_NOTE = `${LEDGER_NOTE} Rows are windowed on their accrual date (earned_at, falling back to created_at) and every status is included.`;

function sum(rows: readonly IncentiveRow[]): number {
  return round2(rows.reduce((total, row) => total + row.amount, 0));
}

function amountPerMonth(rows: readonly IncentiveRow[], stamp: (row: IncentiveRow) => Date | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rows) {
    const at = stamp(row);
    if (!at) continue;
    const key = at.toISOString().slice(0, 7);
    out.set(key, round2((out.get(key) ?? 0) + row.amount));
  }
  return out;
}

export const MANAGEMENT_MONEY_REPORTS: ReportDef[] = [
  {
    key: 'total-incentives-paid',
    group: 'management',
    label: 'Total Incentives Paid',
    description: 'SGD paid out of the incentive ledger inside the range.',
    viz: metricViz({
      label: 'Total Incentives Paid',
      trendTitle: 'Incentives Paid by Month',
      format: 'sgd',
      trend: 'bar',
      tableSheet: 'Payments',
      extraKpis: [{ label: 'Payments', sheet: 'Payments', agg: 'count', format: 'int' }],
    }),
    async build(range) {
      const paid = await loadIncentives(range, 'paid');
      return {
        sheets: [
          ...metricSheets({
            metric: 'Total incentives paid (SGD)',
            value: sum(paid),
            range,
            note: PAID_NOTE,
            byMonth: amountPerMonth(paid, (row) => row.paidAt),
            monthValueLabel: 'Paid (SGD)',
          }),
          {
            name: 'Payments',
            columns: cols(
              ['paidAt', 'Paid At'],
              ['driver', 'Driver'],
              ['role', 'Role'],
              ['jobType', 'Job Type'],
              ['amount', 'Amount (SGD)'],
              ['periodMonth', 'Period'],
              ['jobId', 'Job'],
            ),
            rows: paid.map((row) => ({
              paidAt: fmtDateTime(row.paidAt),
              driver: row.driver,
              role: row.role,
              jobType: row.jobType,
              amount: round2(row.amount),
              periodMonth: row.periodMonth,
              jobId: row.jobId,
            })),
          },
        ],
      };
    },
  },
  {
    key: 'incentives-by-driver',
    group: 'management',
    label: 'Incentive Totals by Driver and Status',
    description: 'Ledger totals per driver, split by status, for the range.',
    // By Status is PENDING / APPROVED / PAID — a handful of slices that do sum
    // to the ledger total, so a donut is honest here.
    viz: {
      kpis: [
        { label: 'Drivers', sheet: 'By Driver', agg: 'count', format: 'int' },
        { label: 'Total Accrued', sheet: 'By Driver', agg: 'sum', column: 'total', format: 'sgd' },
        { label: 'Paid', sheet: 'By Driver', agg: 'sum', column: 'paid', format: 'sgd' },
      ],
      charts: [
        { type: 'hbar', title: 'Total Accrued by Driver', sheet: 'By Driver', x: 'driver', y: 'total', format: 'sgd', limit: TOP_N },
        { type: 'donut', title: 'Ledger Split by Status', sheet: 'By Status', x: 'status', y: 'total', format: 'sgd', limit: 6 },
      ],
      tableSheet: 'By Driver',
    },
    async build(range) {
      const rows = await loadIncentives(range, 'earned');
      const drivers = [...new Set(rows.map((row) => row.driver || '(unnamed)'))].sort();

      return {
        sheets: [
          {
            name: 'By Driver',
            note: EARNED_NOTE,
            columns: cols(
              ['driver', 'Driver'],
              ['entries', 'Ledger Entries'],
              ['total', 'Total (SGD)'],
              ['paid', 'Paid (SGD)'],
              ['approved', 'Approved (SGD)'],
              ['pending', 'Pending (SGD)'],
            ),
            rows: drivers
              .map((driver) => {
                const mine = rows.filter((row) => (row.driver || '(unnamed)') === driver);
                const byStatus = (status: string) => sum(mine.filter((row) => row.status === status));
                return {
                  driver,
                  entries: mine.length,
                  total: sum(mine),
                  paid: byStatus('PAID'),
                  approved: byStatus('APPROVED'),
                  pending: byStatus('PENDING'),
                };
              })
              .sort((a, b) => b.total - a.total || a.driver.localeCompare(b.driver)),
          },
          {
            name: 'By Status',
            columns: cols(['status', 'Status'], ['entries', 'Entries'], ['total', 'Total (SGD)']),
            rows: [...new Set(rows.map((row) => row.status))].sort().map((status) => ({
              status,
              entries: rows.filter((row) => row.status === status).length,
              total: sum(rows.filter((row) => row.status === status)),
            })),
          },
        ],
      };
    },
  },
  {
    key: 'avg-incentive-per-completed-job',
    group: 'management',
    label: 'Average Incentive per Completed Job',
    description: 'Incentive accrued in the range divided by the jobs completed in it.',
    viz: metricViz({
      label: 'Average per Completed Job',
      trendTitle: 'Average per Completed Job by Month',
      format: 'sgd',
      tableSheet: 'By Month',
      extraCharts: [statChart('Inputs', 'Inputs')],
    }),
    async build(range) {
      const [jobs, rows] = await Promise.all([loadJobs(range), loadIncentives(range, 'earned')]);
      const completed = jobs.filter(isCompleted).length;
      const total = sum(rows);

      const byMonth = new Map<string, number>();
      const accrued = amountPerMonth(rows, (row) => row.earnedAt);
      for (const month of monthsInRange(range)) {
        const jobsThatMonth = jobs.filter((job) => monthKey(job.jobDate) === month && isCompleted(job)).length;
        byMonth.set(month, jobsThatMonth === 0 ? 0 : round2((accrued.get(month) ?? 0) / jobsThatMonth));
      }

      return {
        sheets: [
          ...metricSheets({
            metric: 'Average incentive per completed job (SGD)',
            value: completed === 0 ? 0 : round2(total / completed),
            range,
            note: `${EARNED_NOTE} ${RANGE_BASIS_NOTE} Ledger entries are not joined job-by-job — this is total accrual over completed-job count.`,
            byMonth,
            monthValueLabel: 'Average per Completed Job (SGD)',
          }),
          {
            name: 'Inputs',
            columns: cols(['metric', 'Metric'], ['value', 'Value']),
            rows: [
              { metric: 'Incentive accrued in range (SGD)', value: total },
              { metric: 'Ledger entries', value: rows.length },
              { metric: 'Jobs completed in range', value: completed },
            ],
          },
        ],
      };
    },
  },
  {
    key: 'monthly-trends',
    group: 'management',
    label: 'Monthly Trends',
    description: 'One sheet: jobs created, completed and failed, average completion hours, replacements and incentives paid.',
    // One chart per unit, never a second axis. Created/completed/failed are all
    // job counts on one scale, so they share a chart — reading the completion
    // gap is the whole point of the sheet. Hours, replacements and SGD each get
    // their own chart because their scales have nothing to do with each other.
    viz: {
      kpis: [
        { label: 'Jobs Scheduled (planner date)', sheet: 'Monthly Trends', agg: 'sum', column: 'created', format: 'int' },
        { label: 'Jobs Completed', sheet: 'Monthly Trends', agg: 'sum', column: 'completed', format: 'int' },
        { label: 'Jobs Failed', sheet: 'Monthly Trends', agg: 'sum', column: 'failed', format: 'int' },
        { label: 'Incentives Paid', sheet: 'Monthly Trends', agg: 'sum', column: 'incentivesPaid', format: 'sgd' },
      ],
      charts: [
        { type: 'line', title: 'Job Volume by Month', sheet: 'Monthly Trends', x: 'month', y: ['created', 'completed', 'failed'], format: 'int' },
        { type: 'line', title: 'Median Completion Hours by Month', sheet: 'Monthly Trends', x: 'month', y: 'medianHours', format: 'hours' },
        { type: 'line', title: 'Jobs with a Replacement by Month', sheet: 'Monthly Trends', x: 'month', y: 'replacements', format: 'int' },
        { type: 'line', title: 'Incentives Paid by Month', sheet: 'Monthly Trends', x: 'month', y: 'incentivesPaid', format: 'sgd' },
      ],
      tableSheet: 'Monthly Trends',
    },
    async build(range) {
      const [jobs, paid] = await Promise.all([loadJobs(range), loadIncentives(range, 'paid')]);
      const failures = await loadFailures(range, jobs);
      const failedIds = failedJobIds(failures);
      const paidPerMonth = amountPerMonth(paid, (row) => row.paidAt);

      const rows = monthsInRange(range).map((month) => {
        const mine = jobs.filter((job) => monthKey(job.jobDate) === month);
        const hours = mine.map(completionHours).filter((value): value is number => value !== null);
        return {
          month: fmtMonth(month),
          created: mine.length,
          completed: mine.filter(isCompleted).length,
          failed: mine.filter((job: JobRow) => failedIds.has(job.id)).length,
          medianHours: median(hours) ?? 0,
          replacements: mine.filter(hasReplacement).length,
          incentivesPaid: paidPerMonth.get(month) ?? 0,
        };
      });

      return {
        sheets: [
          {
            name: 'Monthly Trends',
            note: `${RANGE_BASIS_NOTE} ${PAID_NOTE}`,
            columns: cols(
              ['month', 'Month'],
              ['created', 'Jobs Created'],
              ['completed', 'Jobs Completed'],
              ['failed', 'Jobs Failed'],
              ['medianHours', 'Median Completion Hours'],
              ['replacements', 'Jobs with Replacement'],
              ['incentivesPaid', 'Incentives Paid (SGD)'],
            ),
            rows,
          },
          {
            name: 'Range',
            columns: cols(['metric', 'Metric'], ['value', 'Value']),
            rows: [
              { metric: 'From', value: fmtDate(range.from) },
              { metric: 'To', value: fmtDate(range.to) },
              { metric: 'Months covered', value: rows.length },
            ],
          },
        ],
      };
    },
  },
];
