/**
 * Headline KPI strips. Each tab's four figures are derived here so the tab
 * components stay presentational (and inside react-doctor's complexity
 * budget). Rendered with the shared neutral `StatStrip`.
 */

import type { CcePayload, CrewPayload, DailyJobsPayload, IncentivesPayload } from '@/lib/managementDashboard/types';
import type { StatStripItem } from '@/components/ui/stat/StatStrip';
import { dec1, int, money, pct, share } from './format';

const sum = <T,>(rows: readonly T[], pick: (row: T) => number): number => rows.reduce((total, row) => total + pick(row), 0);

/** Percentage change against a baseline; 0 when the baseline is 0. */
function changePct(current: number, previous: number): number {
  if (!previous) return 0;
  return ((current - previous) / previous) * 100;
}

/** "+4.2 pp" / "−3.0 pp" / "no change" — percentage-point movement. */
function signedPp(value: number): string {
  if (!Number.isFinite(value) || value === 0) return 'no change';
  return `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(1)} pp`;
}

export function jobsHero(payload: DailyJobsPayload): StatStripItem[] {
  const created = sum(payload.buckets, (b) => b.created);
  const completed = sum(payload.buckets, (b) => b.completed);
  return [
    { label: 'Created today', value: int(payload.hero.createdToday), sub: `${int(created)} in window` },
    { label: 'Completed today', value: int(payload.hero.completedToday), sub: `${int(completed)} in window` },
    { label: 'Open backlog', value: int(payload.hero.openBacklog), sub: 'All non-terminal jobs' },
    {
      // Job status, not crew visits: a multi-visit job stays open until its last visit closes.
      label: 'Jobs closed %',
      value: pct(payload.hero.completionPctMtd),
      sub: `Completed ÷ (created − cancelled), jobs created in window · prev month ${pct(payload.hero.completionPctPrevMonth)} (${signedPp(payload.hero.completionPctMtd - payload.hero.completionPctPrevMonth)})`,
    },
  ];
}

export function cceHero(payload: CcePayload): StatStripItem[] {
  const monthJobs = sum(payload.leaderboard, (row) => row.month);
  const activeThisMonth = payload.leaderboard.filter((row) => row.month > 0).length;
  const activeToday = payload.leaderboard.filter((row) => row.today > 0).length;
  const top = payload.leaderboard[0];
  return [
    { label: 'Jobs in window', value: int(monthJobs), sub: `${int(activeThisMonth)} CCE active` },
    { label: 'Active CCE today', value: int(activeToday), sub: 'Raised at least one job' },
    { label: 'Avg jobs per CCE', value: activeThisMonth ? dec1(monthJobs / activeThisMonth) : '0.0', sub: 'Across the window' },
    { label: 'Top CCE', value: top?.name ?? '—', sub: top ? `${int(top.month)} jobs` : 'No jobs in window' },
  ];
}

export function crewHero(payload: CrewPayload): StatStripItem[] {
  const assigned = sum(payload.leaderboard, (row) => row.assigned);
  const completed = sum(payload.leaderboard, (row) => row.completed);
  const failed = sum(payload.leaderboard, (row) => row.failed);
  const top = payload.leaderboard[0];
  return [
    { label: 'Completed', value: int(completed), sub: `${int(failed)} failed` },
    { label: 'Assigned', value: int(assigned), sub: `${int(payload.leaderboard.length)} crew` },
    { label: 'Crew completion %', value: pct(assigned ? (completed / assigned) * 100 : 0), sub: 'Jobs the crew finished their part of ÷ jobs handled' },
    { label: 'Top performer', value: top?.name ?? '—', sub: top ? `${int(top.completed)} completed` : 'No jobs in window' },
  ];
}

export function incentivesHero(payload: IncentivesPayload): StatStripItem[] {
  const { tiles } = payload;
  // Older cached payloads may predate monthTotal / plannedRosterDuty.
  const monthTotal = tiles.monthTotal ?? tiles.totalMtd;
  const planned = tiles.plannedRosterDuty ?? 0;
  return [
    {
      label: 'Earned to date',
      value: money(tiles.totalMtd),
      sub: planned > 0 ? `Excludes ${money(planned)} roster duty after today` : `Prev month total ${money(tiles.prevMonthTotal)}`,
      delta: { value: Number(changePct(tiles.totalMtd, tiles.prevMonthTotal).toFixed(1)), label: "vs last month's total" },
    },
    { label: 'Month total (ledger)', value: money(monthTotal), sub: 'Incl. planned roster duty · matches the crew table' },
    { label: 'Projected month-end', value: money(tiles.projectedMonthEnd), sub: 'Run-rate to month close' },
    { label: 'Roster duty share', value: share(tiles.rosterShare), sub: 'Of the month total' },
    { label: 'Deductions', value: money(tiles.deductions), sub: 'Netted off the tables' },
  ];
}
