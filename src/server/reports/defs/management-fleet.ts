// Higher Management — which vehicles keep coming back, and how heavily the
// replacement pool is leaned on.
import type { ReportDef } from '../types';
import { fmtDate, pct } from '../range';
import {
  RANGE_BASIS_NOTE,
  companyKey,
  hasReplacement,
  isCompleted,
  loadJobs,
  scopeLabels,
  type JobRow,
} from '../jobs';
import { byCountDesc, groupBy } from '../aggregate';
import { cols, jobsPerMonth, metricSheets } from '../sheets';
import { TOP_N, metricViz, statChart } from '../viz';

const NO_PLATE = '(no plate recorded)';

function plateOf(job: JobRow): string {
  return job.vehicleNumber || NO_PLATE;
}

/** Vehicle → its jobs, largest first. */
function byVehicle(jobs: readonly JobRow[]): Array<[string, JobRow[]]> {
  return [...groupBy(jobs, plateOf).entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  );
}

const VEHICLE_COLUMNS = cols(
  ['vehicleNumber', 'Vehicle'],
  ['model', 'Model'],
  ['jobs', 'Jobs'],
  ['completed', 'Completed'],
  ['companies', 'Companies'],
  ['firstJob', 'First Job Date'],
  ['lastJob', 'Last Job Date'],
  ['scopes', 'Scopes Seen'],
);

function vehicleRow([plate, jobs]: [string, JobRow[]]): Record<string, unknown> {
  const dates = jobs.map((job) => job.jobDate).sort();
  return {
    vehicleNumber: plate,
    model: jobs.find((job) => job.vehicleModel)?.vehicleModel ?? '',
    jobs: jobs.length,
    completed: jobs.filter(isCompleted).length,
    companies: [...new Set(jobs.flatMap((job) => (job.company ? [job.company] : [])))].join(', '),
    firstJob: fmtDate(dates[0]),
    lastJob: fmtDate(dates[dates.length - 1]),
    scopes: [...new Set(jobs.flatMap(scopeLabels))].join(' · '),
  };
}

export const MANAGEMENT_FLEET_REPORTS: ReportDef[] = [
  {
    key: 'vehicles-repeat-jobs',
    group: 'management',
    label: 'Vehicles with Repeat Jobs',
    description: 'Every vehicle that came through the planner more than once in the range.',
    viz: {
      kpis: [
        { label: 'Repeat Vehicles', sheet: 'Repeat Vehicles', agg: 'count', format: 'int' },
        { label: 'Jobs on Repeat Vehicles', sheet: 'Repeat Vehicles', agg: 'sum', column: 'jobs', format: 'int' },
      ],
      charts: [
        { type: 'hbar', title: 'Jobs per Repeat Vehicle', sheet: 'Repeat Vehicles', x: 'vehicleNumber', y: 'jobs', format: 'int', limit: TOP_N },
        statChart('Summary', 'Summary'),
      ],
      tableSheet: 'Repeat Vehicles',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const repeats = byVehicle(jobs).filter(([, vehicleJobs]) => vehicleJobs.length > 1);
      return {
        sheets: [
          {
            name: 'Repeat Vehicles',
            note: RANGE_BASIS_NOTE,
            columns: VEHICLE_COLUMNS,
            rows: repeats.map(vehicleRow),
          },
          {
            name: 'Summary',
            columns: cols(['metric', 'Metric'], ['value', 'Value']),
            rows: [
              { metric: 'Distinct vehicles in range', value: new Set(jobs.map(plateOf)).size },
              { metric: 'Vehicles with more than one job', value: repeats.length },
              { metric: 'Jobs on repeat vehicles', value: repeats.reduce((sum, [, v]) => sum + v.length, 0) },
            ],
          },
        ],
      };
    },
  },
  {
    key: 'vehicles-most-jobs',
    group: 'management',
    label: 'Vehicles with the Most Jobs',
    description: 'Top 50 vehicles by job count — the plates absorbing the most planner effort.',
    viz: {
      kpis: [
        { label: 'Vehicles Listed', sheet: 'Top 50 Vehicles', agg: 'count', format: 'int' },
        { label: 'Jobs on Listed Vehicles', sheet: 'Top 50 Vehicles', agg: 'sum', column: 'jobs', format: 'int' },
        { label: 'Completed', sheet: 'Top 50 Vehicles', agg: 'sum', column: 'completed', format: 'int' },
      ],
      charts: [
        { type: 'hbar', title: 'Busiest Vehicles', sheet: 'Top 50 Vehicles', x: 'vehicleNumber', y: 'jobs', format: 'int', limit: TOP_N },
      ],
      tableSheet: 'Top 50 Vehicles',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      return {
        sheets: [
          {
            name: 'Top 50 Vehicles',
            note: RANGE_BASIS_NOTE,
            columns: VEHICLE_COLUMNS,
            rows: byVehicle(jobs).slice(0, 50).map(vehicleRow),
          },
        ],
      };
    },
  },
  {
    key: 'jobs-with-replacement',
    group: 'management',
    label: 'Jobs with a Replacement Vehicle',
    description: 'Every job where a replacement vehicle was actually assigned.',
    // A flat list of jobs — nothing here aggregates into a chart worth drawing,
    // so the dashboard is the KPI row over the table.
    viz: {
      kpis: [
        { label: 'Jobs in Range', sheet: 'Summary', agg: 'first', column: 'value', format: 'int' },
        { label: 'Jobs with a Replacement', sheet: 'Replacement Jobs', agg: 'count', format: 'int' },
      ],
      charts: [],
      tableSheet: 'Replacement Jobs',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const withReplacement = jobs.filter(hasReplacement);
      return {
        sheets: [
          {
            name: 'Replacement Jobs',
            note: `${RANGE_BASIS_NOTE} A job counts when a replacement plate is recorded, regardless of the customer's accept/decline decision.`,
            columns: cols(
              ['jobDate', 'Job Date'],
              ['vehicleNumber', 'Vehicle'],
              ['company', 'Company'],
              ['replacementVehicle', 'Replacement Vehicle'],
              ['decision', 'Replacement Decision'],
              ['scope', 'Job Scope'],
              ['status', 'Status'],
            ),
            rows: withReplacement.map((job) => ({
              jobDate: fmtDate(job.jobDate),
              vehicleNumber: job.vehicleNumber,
              company: job.company,
              replacementVehicle: job.replacementVehicle,
              decision: job.replacementDecision,
              scope: scopeLabels(job).join(' · '),
              status: job.status,
            })),
          },
          {
            name: 'Summary',
            columns: cols(['metric', 'Metric'], ['value', 'Value']),
            rows: [
              { metric: 'Jobs in range', value: jobs.length },
              { metric: 'Jobs with a replacement', value: withReplacement.length },
              { metric: 'Share of jobs (%)', value: pct(withReplacement.length, jobs.length) },
              { metric: 'Distinct replacement vehicles used', value: new Set(withReplacement.map((job) => job.replacementVehicle)).size },
            ],
          },
        ],
      };
    },
  },
  {
    key: 'replacement-percentage',
    group: 'management',
    label: 'Replacement Percentage',
    description: 'Share of jobs that needed a replacement vehicle, month by month.',
    // Only metricSheets — By Month is both the trend and the only detail there is.
    viz: metricViz({
      label: 'Replacement Rate',
      trendTitle: 'Replacement Rate by Month',
      format: 'pct',
      tableSheet: 'By Month',
    }),
    async build(range) {
      const jobs = await loadJobs(range);
      const totals = jobsPerMonth(jobs, () => true);
      const hits = jobsPerMonth(jobs, hasReplacement);
      const byMonth = new Map<string, number>();
      for (const [month, total] of totals) byMonth.set(month, pct(hits.get(month) ?? 0, total));

      return {
        sheets: metricSheets({
          metric: 'Replacement rate (%)',
          value: pct(jobs.filter(hasReplacement).length, jobs.length),
          range,
          note: RANGE_BASIS_NOTE,
          byMonth,
          monthValueLabel: 'Replacement Rate (%)',
        }),
      };
    },
  },
  {
    key: 'replacement-usage-by-company',
    group: 'management',
    label: 'Replacement Usage by Company',
    description: 'Which customers consume the replacement pool, ranked by usage.',
    viz: {
      kpis: [
        { label: 'Companies Using Replacements', sheet: 'By Company', agg: 'count', format: 'int' },
        { label: 'Jobs with a Replacement', sheet: 'By Company', agg: 'sum', column: 'withReplacement', format: 'int' },
      ],
      charts: [
        { type: 'hbar', title: 'Replacements by Company', sheet: 'By Company', x: 'company', y: 'withReplacement', format: 'int', limit: TOP_N },
        { type: 'hbar', title: 'Replacement Rate by Company', sheet: 'By Company', x: 'company', y: 'rate', format: 'pct', limit: TOP_N },
      ],
      tableSheet: 'By Company',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const totals = new Map<string, number>();
      const replaced = new Map<string, number>();
      for (const job of jobs) {
        const key = companyKey(job);
        totals.set(key, (totals.get(key) ?? 0) + 1);
        if (hasReplacement(job)) replaced.set(key, (replaced.get(key) ?? 0) + 1);
      }

      return {
        sheets: [
          {
            name: 'By Company',
            note: RANGE_BASIS_NOTE,
            columns: cols(
              ['company', 'Company'],
              ['jobs', 'Jobs'],
              ['withReplacement', 'Jobs with Replacement'],
              ['rate', 'Replacement Rate (%)'],
              ['vehicles', 'Distinct Replacement Vehicles'],
            ),
            rows: byCountDesc(replaced).map(([company, count]) => ({
              company,
              jobs: totals.get(company) ?? 0,
              withReplacement: count,
              rate: pct(count, totals.get(company) ?? 0),
              vehicles: new Set(
                jobs.flatMap((job) =>
                  companyKey(job) === company && hasReplacement(job) ? [job.replacementVehicle] : [],
                ),
              ).size,
            })),
          },
        ],
      };
    },
  },
];
