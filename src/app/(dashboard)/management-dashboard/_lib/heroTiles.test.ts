import { describe, expect, it } from 'vitest';
import type { CrewPayload, DailyJobsPayload, IncentivesPayload } from '@/lib/managementDashboard/types';
import { crewHero, incentivesHero, jobsHero } from './heroTiles';

const WINDOW = { from: '2026-10-01', to: '2026-10-31', grain: 'day', cat: 'all', month: '2026-10' } as const;

function incentives(tiles: Partial<IncentivesPayload['tiles']>): IncentivesPayload {
  return {
    month: '2026-10',
    tiles: {
      totalMtd: 790, monthTotal: 2050, plannedRosterDuty: 1260, projectedMonthEnd: 2050,
      prevMonthTotal: 2000, rosterShare: 1, deductions: 0, ...tiles,
    },
    crew: [],
    split: { detailing: 0, recovery: 0, rosterDuty: 2050 },
    trend: [],
  };
}

const labels = (items: { label: string }[]) => items.map((i) => i.label);

describe('incentivesHero', () => {
  it('labels the to-date figure apart from the ledger month total and says what it leaves out', () => {
    const items = incentivesHero(incentives({}));
    expect(labels(items)).toContain('Earned to date');
    expect(labels(items)).not.toContain('Total payout MTD');
    const earned = items.find((i) => i.label === 'Earned to date');
    expect(earned?.value).toContain('790');
    expect(earned?.sub).toMatch(/excludes .*1,260.* roster duty after today/i);
    const month = items.find((i) => i.label === 'Month total (ledger)');
    expect(month?.value).toContain('2,050');
  });

  it('falls back to the to-date figure when an older payload has no month total', () => {
    const legacy = incentives({});
    const oldTiles: Partial<IncentivesPayload['tiles']> = { ...legacy.tiles };
    delete oldTiles.monthTotal;
    delete oldTiles.plannedRosterDuty;
    const items = incentivesHero({ ...legacy, tiles: oldTiles as IncentivesPayload['tiles'] });
    expect(items.find((i) => i.label === 'Month total (ledger)')?.value).toContain('790');
  });
});

describe('completion labels', () => {
  it('gives job-status completion and crew completion different names', () => {
    const jobs: DailyJobsPayload = {
      window: WINDOW,
      hero: { createdToday: 0, completedToday: 0, openBacklog: 0, completionPctMtd: 25.5, completionPctPrevMonth: 20 },
      buckets: [],
      slotHeat: { rows: [], cols: [], matrix: [] },
      jobsByBucket: {},
    };
    const crew: CrewPayload = { window: WINDOW, leaderboard: [], completionTrend: [] };
    const jobLabels = labels(jobsHero(jobs));
    const crewLabels = labels(crewHero(crew));
    expect(jobLabels).toContain('Jobs closed %');
    expect(crewLabels).toContain('Crew completion %');
    expect(jobLabels.filter((l) => crewLabels.includes(l))).toEqual([]);
  });
});
