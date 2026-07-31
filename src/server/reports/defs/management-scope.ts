// Higher Management — what work the planner actually does, and how long each
// kind of work takes end to end.
import type { ReportDef } from '../types';
import { fmtDate, fmtDateTime, median, pct, round1 } from '../range';
import {
  RANGE_BASIS_NOTE,
  completedAt,
  completionHours,
  isCompleted,
  loadJobs,
  scopeLabels,
  type JobRow,
} from '../jobs';
import { byCountDesc } from '../aggregate';
import { cols } from '../sheets';
import { TOP_N, statChart } from '../viz';

const TIMING_NOTE =
  'Completion time runs from the job\'s created_at to its completion stamp. fc_detailing_jobs has no completed_at column, so the completion stamp is updated_at on a COMPLETED job — the same rule the Job Journey timeline uses. A later edit to a completed job moves that stamp.';

/** Scope → completion hours for every completed job carrying that scope. A
 *  job with three visits contributes to all three scopes. */
function hoursByScope(jobs: readonly JobRow[]): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const job of jobs) {
    const hours = completionHours(job);
    if (hours === null) continue;
    for (const scope of scopeLabels(job)) {
      const bucket = out.get(scope);
      if (bucket) bucket.push(hours);
      else out.set(scope, [hours]);
    }
  }
  return out;
}

export const MANAGEMENT_SCOPE_REPORTS: ReportDef[] = [
  {
    key: 'jobs-by-scope',
    group: 'management',
    label: 'Jobs by Scope',
    description: 'Volume per workshop scope, with completion and failure counts alongside.',
    viz: {
      kpis: [
        { label: 'Distinct Scopes', sheet: 'By Scope', agg: 'count', format: 'int' },
        { label: 'Job-Scope Pairs', sheet: 'By Scope', agg: 'sum', column: 'jobs', format: 'int' },
        { label: 'Completed', sheet: 'By Scope', agg: 'sum', column: 'completed', format: 'int' },
      ],
      charts: [
        { type: 'hbar', title: 'Jobs by Scope', sheet: 'By Scope', x: 'scope', y: 'jobs', format: 'int', limit: TOP_N },
        { type: 'hbar', title: 'Completion Rate by Scope', sheet: 'By Scope', x: 'scope', y: 'completionRate', format: 'pct', limit: TOP_N },
        statChart('Coverage', 'Coverage'),
      ],
      tableSheet: 'By Scope',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const totals = new Map<string, number>();
      const completed = new Map<string, number>();
      for (const job of jobs) {
        for (const scope of scopeLabels(job)) {
          totals.set(scope, (totals.get(scope) ?? 0) + 1);
          if (isCompleted(job)) completed.set(scope, (completed.get(scope) ?? 0) + 1);
        }
      }
      const noScope = jobs.filter((job) => scopeLabels(job).length === 0).length;

      return {
        sheets: [
          {
            name: 'By Scope',
            note: `${RANGE_BASIS_NOTE} A job with several workshop visits counts once per distinct scope, so the total exceeds the job count.`,
            columns: cols(
              ['scope', 'Scope'],
              ['jobs', 'Jobs'],
              ['completed', 'Completed'],
              ['completionRate', 'Completion Rate (%)'],
            ),
            rows: byCountDesc(totals).map(([scope, count]) => ({
              scope,
              jobs: count,
              completed: completed.get(scope) ?? 0,
              completionRate: pct(completed.get(scope) ?? 0, count),
            })),
          },
          {
            name: 'Coverage',
            columns: cols(['metric', 'Metric'], ['value', 'Value']),
            rows: [
              { metric: 'Jobs in range', value: jobs.length },
              { metric: 'Distinct scopes', value: totals.size },
              { metric: 'Jobs with no scope recorded', value: noScope },
            ],
          },
        ],
      };
    },
  },
  {
    key: 'median-completion-time-by-scope',
    group: 'management',
    label: 'Median Completion Time by Scope',
    description: 'Typical hours from job creation to completion, per scope.',
    viz: {
      kpis: [
        { label: 'Scopes Measured', sheet: 'Median by Scope', agg: 'count', format: 'int' },
        { label: 'Completed Jobs Measured', sheet: 'Median by Scope', agg: 'sum', column: 'completedJobs', format: 'int' },
      ],
      charts: [
        { type: 'hbar', title: 'Median Hours by Scope', sheet: 'Median by Scope', x: 'scope', y: 'medianHours', format: 'hours', limit: TOP_N },
        statChart('Overall', 'Overall'),
      ],
      tableSheet: 'Median by Scope',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const byScope = hoursByScope(jobs);
      const rows = [...byScope.entries()]
        .map(([scope, hours]) => ({
          scope,
          completedJobs: hours.length,
          medianHours: median(hours) ?? 0,
          fastestHours: round1(Math.min(...hours)),
          slowestHours: round1(Math.max(...hours)),
        }))
        .sort((a, b) => b.medianHours - a.medianHours || a.scope.localeCompare(b.scope));

      const allHours = jobs.map(completionHours).filter((h): h is number => h !== null);

      return {
        sheets: [
          {
            name: 'Median by Scope',
            note: TIMING_NOTE,
            columns: cols(
              ['scope', 'Scope'],
              ['completedJobs', 'Completed Jobs'],
              ['medianHours', 'Median Hours'],
              ['fastestHours', 'Fastest Hours'],
              ['slowestHours', 'Slowest Hours'],
            ),
            rows,
          },
          {
            name: 'Overall',
            columns: cols(['metric', 'Metric'], ['value', 'Value']),
            rows: [
              { metric: 'Completed jobs measured', value: allHours.length },
              { metric: 'Median hours (all scopes)', value: median(allHours) ?? 0 },
              { metric: 'Completed jobs with no timestamps', value: jobs.filter(isCompleted).length - allHours.length },
            ],
          },
        ],
      };
    },
  },
  {
    key: 'longest-completion-time-by-scope',
    group: 'management',
    label: 'Longest Completion Time by Scope',
    description: 'The slowest job per scope, and the 50 slowest jobs overall.',
    viz: {
      kpis: [
        { label: 'Scopes Measured', sheet: 'Longest by Scope', agg: 'count', format: 'int' },
        { label: 'Slowest Job (Hours)', sheet: 'Slowest 50 Jobs', agg: 'first', column: 'hours', format: 'hours' },
      ],
      charts: [
        { type: 'hbar', title: 'Longest Hours by Scope', sheet: 'Longest by Scope', x: 'scope', y: 'longestHours', format: 'hours', limit: TOP_N },
      ],
      tableSheet: 'Slowest 50 Jobs',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const byScope = hoursByScope(jobs);

      const slowestJobs = jobs
        .map((job) => ({ job, hours: completionHours(job) }))
        .filter((entry): entry is { job: JobRow; hours: number } => entry.hours !== null)
        .sort((a, b) => b.hours - a.hours)
        .slice(0, 50);

      return {
        sheets: [
          {
            name: 'Longest by Scope',
            note: TIMING_NOTE,
            columns: cols(
              ['scope', 'Scope'],
              ['completedJobs', 'Completed Jobs'],
              ['longestHours', 'Longest Hours'],
              ['medianHours', 'Median Hours'],
            ),
            rows: [...byScope.entries()]
              .map(([scope, hours]) => ({
                scope,
                completedJobs: hours.length,
                longestHours: round1(Math.max(...hours)),
                medianHours: median(hours) ?? 0,
              }))
              .sort((a, b) => b.longestHours - a.longestHours || a.scope.localeCompare(b.scope)),
          },
          {
            name: 'Slowest 50 Jobs',
            columns: cols(
              ['hours', 'Hours'],
              ['jobDate', 'Job Date'],
              ['vehicleNumber', 'Vehicle'],
              ['company', 'Company'],
              ['scope', 'Job Scope'],
              ['createdAt', 'Created At'],
              ['completedAt', 'Completed At'],
            ),
            rows: slowestJobs.map(({ job, hours }) => ({
              hours,
              jobDate: fmtDate(job.jobDate),
              vehicleNumber: job.vehicleNumber,
              company: job.company,
              scope: scopeLabels(job).join(' · '),
              createdAt: fmtDateTime(job.createdAt),
              completedAt: fmtDateTime(completedAt(job)),
            })),
          },
        ],
      };
    },
  },
];
