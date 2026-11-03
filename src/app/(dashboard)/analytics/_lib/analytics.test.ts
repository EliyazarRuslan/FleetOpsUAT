import { describe, expect, it } from 'vitest';
import { businessKpiItems, hasHeat, hasTrend, jobStatusItems, jobTypeItems } from './analytics';

describe('jobTypeItems', () => {
  it('sentence-cases types and drops zero rows', () => {
    expect(jobTypeItems([{ type: 'RECOVERY', count: 3 }, { type: 'TOWING', count: 0 }, { type: null, count: 1 }])).toEqual([
      { label: 'Recovery', count: 3 },
      { label: 'Unknown', count: 1 },
    ]);
  });

  it('is empty when the API returns nothing', () => {
    expect(jobTypeItems([])).toEqual([]);
    expect(jobTypeItems(undefined)).toEqual([]);
  });
});

describe('jobStatusItems', () => {
  it('keeps the raw code per label for colouring', () => {
    const { items, rawByLabel } = jobStatusItems([{ status: 'IN_PROGRESS', count: 2 }]);
    expect(items).toEqual([{ label: 'In progress', count: 2 }]);
    expect(rawByLabel.get('In progress')).toBe('IN_PROGRESS');
  });
});

describe('hasTrend / hasHeat', () => {
  it('treat missing or all-zero series as no data', () => {
    expect(hasTrend(undefined)).toBe(false);
    expect(hasTrend([{ date: '2026-10-01', count: 0 }])).toBe(false);
    expect(hasTrend([{ date: '2026-10-01', count: 4 }])).toBe(true);
    expect(hasHeat(undefined)).toBe(false);
    expect(hasHeat([[0, 0], [0, 1]])).toBe(true);
  });
});

describe('businessKpiItems', () => {
  const base = {
    totalVehicles: 0, fabricVehicles: 0, totalCustomers: 3, totalJobs: 0, totalDetailingJobs: 172,
    totalEvents: 0, totalAccidents: 0, vehiclesByType: [], statusBreakdown: [], servicingOverdue: [],
    jobsByType: [], jobsByStatus: [],
  };

  it('names each job count after the table it counts, so it cannot be confused with Reports', () => {
    const items = businessKpiItems(base);
    const labels = items.map((i) => i.label);
    expect(labels).not.toContain('Dispatch jobs');
    expect(labels).toContain('Wash & handoff jobs');
    expect(labels).toContain('Planner jobs');
    expect(items.find((i) => i.label === 'Planner jobs')?.value).toBe(172);
    expect(items.find((i) => i.label === 'Planner jobs')?.sub).toMatch(/all time/i);
  });
});
