/**
 * Management Dashboard → Excel: pure payload-to-rows flatteners, one pair of
 * sheets per tab. Kept out of the export route so the route stays a dispatcher
 * and these stay unit-testable.
 *
 * New file for the export lane (2026-09-04) — the loaders that produce these
 * payloads live in src/server/managementDashboard/.
 */
import type { CcePayload, CrewPayload, DailyJobsPayload, IncentivesPayload } from './types';

export interface ExportSheet {
  name: string;
  rows: Record<string, unknown>[];
}

const pct = (value: number): number => Math.round(value * 10) / 10;
const money = (value: number): number => Math.round(value * 100) / 100;

export function jobsSheets(payload: DailyJobsPayload): ExportSheet[] {
  const buckets = payload.buckets.map((b) => ({
    'Period': b.label,
    'Key': b.key,
    'Created': b.created,
    'Detailing': b.createdDetailing,
    'Recovery': b.createdRecovery,
    'Completed': b.completed,
    'Cancelled': b.cancelled,
    'Failed': b.failed,
    'Open': b.open,
    'Jobs closed %': pct(b.completionPct),
    'Failed %': pct(b.failedPct),
    'Cancelled %': pct(b.cancelledPct),
  }));

  const jobs = Object.entries(payload.jobsByBucket).flatMap(([key, rows]) =>
    rows.map((r) => ({
      'Period': key,
      'Ref': r.ref ?? '',
      'Date': r.date,
      'Category': r.category,
      'Slot': r.slot ?? '',
      'Vehicle': r.vehicle ?? '',
      'Company': r.company ?? '',
      'CCE': r.cce ?? '',
      'Crew': r.crew.join(', '),
      'Status': r.status ?? '',
    })),
  );

  return [{ name: 'Buckets', rows: buckets }, { name: 'Jobs', rows: jobs }];
}

export function cceSheets(payload: CcePayload): ExportSheet[] {
  const leaderboard = payload.leaderboard.map((r, i) => ({
    'Rank': i + 1,
    'CCE': r.name,
    'Email': r.email ?? '',
    'Jobs (window)': r.month,
    'Today': r.today,
    'Active days': r.activeDays,
    'Avg / active day': pct(r.avgPerActiveDay),
    'Dispatched': r.dispatched,
  }));

  const manpower = payload.manpower.map((m) => ({
    'Period': m.label,
    'Key': m.key,
    'Active CCE': m.activeCce,
    'Jobs': m.jobs,
    'Avg / CCE': pct(m.avgPerCce),
  }));

  return [{ name: 'Leaderboard', rows: leaderboard }, { name: 'Manpower', rows: manpower }];
}

export function incentivesSheets(payload: IncentivesPayload): ExportSheet[] {
  const crew = payload.crew.map((c) => ({
    'Crew': c.name,
    'Detailing': money(c.detailing),
    'Recovery': money(c.recovery),
    'of which roster duty': money(c.rosterDuty),
    'Deductions': money(c.deductions),
    'Total': money(c.total),
  }));

  const trend = payload.trend.map((t) => ({
    'Month': t.month,
    'Total': money(t.total),
    'Detailing': money(t.detailing),
    'Recovery': money(t.recovery),
  }));

  return [{ name: 'Crew', rows: crew }, { name: 'Trend', rows: trend }];
}

export function crewSheets(payload: CrewPayload): ExportSheet[] {
  const leaderboard = payload.leaderboard.map((r) => ({
    'Rank': r.rank,
    'Crew': r.name,
    'Assigned': r.assigned,
    'Completed': r.completed,
    'Crew completion %': pct(r.completionPct),
    'Detailing': r.detailing,
    'Recovery': r.recovery,
    'Failed': r.failed,
    'Worked days': r.workedDays,
    'Avg / worked day': pct(r.avgPerWorkedDay),
    'OT hours': pct(r.otHours),
  }));

  const trend = payload.completionTrend.map((t) => ({
    'Period': t.label,
    'Key': t.key,
    'Assigned': t.assigned,
    'Completed': t.completed,
    'Crew completion %': pct(t.completionPct),
  }));

  return [{ name: 'Leaderboard', rows: leaderboard }, { name: 'Crew completion trend', rows: trend }];
}
