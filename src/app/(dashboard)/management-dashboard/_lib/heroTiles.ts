/**
 * Hero-band view models. Each tab's four headline figures are derived here so
 * the tab components stay presentational (and inside react-doctor's complexity
 * budget).
 */

import type { CcePayload, CrewPayload, DailyJobsPayload, IncentivesPayload } from '@/lib/managementDashboard/types';
import type { HeroTile } from './dashTypes';
import { dec1, int, money, pct, share } from './format';

const sum = <T,>(rows: readonly T[], pick: (row: T) => number): number => rows.reduce((total, row) => total + pick(row), 0);

/** Percentage change against a baseline; 0 when the baseline is 0. */
function changePct(current: number, previous: number): number {
  if (!previous) return 0;
  return ((current - previous) / previous) * 100;
}

export function jobsHero(payload: DailyJobsPayload): HeroTile[] {
  const created = sum(payload.buckets, (b) => b.created);
  const completed = sum(payload.buckets, (b) => b.completed);
  return [
    { label: 'Created today', value: int(payload.hero.createdToday), sub: `${int(created)} in window`, accent: 'gold' },
    { label: 'Completed today', value: int(payload.hero.completedToday), sub: `${int(completed)} in window`, accent: 'green' },
    { label: 'Open backlog', value: int(payload.hero.openBacklog), sub: 'all non-terminal jobs', accent: 'neutral' },
    {
      label: 'Completion % MTD',
      value: pct(payload.hero.completionPctMtd),
      sub: `prev month ${pct(payload.hero.completionPctPrevMonth)}`,
      delta: { value: payload.hero.completionPctMtd - payload.hero.completionPctPrevMonth, suffix: ' pp', goodWhenUp: true },
      accent: 'green',
    },
  ];
}

export function cceHero(payload: CcePayload): HeroTile[] {
  const monthJobs = sum(payload.leaderboard, (row) => row.month);
  const activeThisMonth = payload.leaderboard.filter((row) => row.month > 0).length;
  const activeToday = payload.leaderboard.filter((row) => row.today > 0).length;
  const top = payload.leaderboard[0];
  return [
    { label: 'Jobs in window', value: int(monthJobs), sub: `${int(activeThisMonth)} CCE active`, accent: 'gold' },
    { label: 'Active CCE today', value: int(activeToday), sub: 'raised at least one job', accent: 'neutral' },
    { label: 'Avg jobs per CCE', value: activeThisMonth ? dec1(monthJobs / activeThisMonth) : '0.0', sub: 'across the window', accent: 'green' },
    { label: 'Top CCE', value: top?.name ?? '—', sub: top ? `${int(top.month)} jobs` : 'no jobs in window', accent: 'gold' },
  ];
}

export function crewHero(payload: CrewPayload): HeroTile[] {
  const assigned = sum(payload.leaderboard, (row) => row.assigned);
  const completed = sum(payload.leaderboard, (row) => row.completed);
  const failed = sum(payload.leaderboard, (row) => row.failed);
  const top = payload.leaderboard[0];
  return [
    { label: 'Completed', value: int(completed), sub: `${int(failed)} failed`, accent: 'green' },
    { label: 'Assigned', value: int(assigned), sub: `${int(payload.leaderboard.length)} crew`, accent: 'neutral' },
    { label: 'Completion %', value: pct(assigned ? (completed / assigned) * 100 : 0), sub: 'completed ÷ assigned', accent: 'gold' },
    { label: 'Top performer', value: top?.name ?? '—', sub: top ? `${int(top.completed)} completed` : 'no jobs in window', accent: 'gold' },
  ];
}

export function incentivesHero(payload: IncentivesPayload): HeroTile[] {
  const { tiles } = payload;
  return [
    {
      label: 'Total payout MTD',
      value: money(tiles.totalMtd),
      sub: `prev month ${money(tiles.prevMonthTotal)}`,
      delta: { value: changePct(tiles.totalMtd, tiles.prevMonthTotal), suffix: '%', goodWhenUp: true },
      accent: 'gold',
    },
    { label: 'Projected month-end', value: money(tiles.projectedMonthEnd), sub: 'run-rate to month close', accent: 'green' },
    { label: 'Roster duty share', value: share(tiles.rosterShare), sub: 'of total payout', accent: 'neutral' },
    { label: 'Deductions', value: money(tiles.deductions), sub: 'netted off the tables', accent: 'red' },
  ];
}
