import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('@/server/accidents/analytics', () => ({ loadIncidentFacts: m.load }));

import { loadAccidents, monthLabel } from './accidents';

describe('Accidents tab loader', () => {
  it('month labels match the dashboard month grain', () => {
    expect(monthLabel('2026-10')).toBe('Oct 26');
  });

  it('reads the driver year once and folds the window', async () => {
    m.load.mockResolvedValue([
      { caseId: 'c1', incidentNo: 'ACC-2026-00001', vehicle: 'SBA1A', severity: 'MAJOR', status: 'REPORTED', driver: 'Tan',
        startedOn: '2026-10-02', endedOn: null, downtimeDays: null, location: 'Changi Rd', costs: { OD: 100 } },
    ]);
    const window = { from: '2026-10-01', to: '2026-10-31', grain: 'day' as const, cat: 'all' as const, month: '2026-10' };
    const p = await loadAccidents(window);
    expect(m.load).toHaveBeenCalledTimes(1);
    expect(m.load).toHaveBeenCalledWith({ from: '2025-11-01', to: '2026-10-31' });
    expect(p.kpis).toEqual({ incidents: 1, major: 1, open: 1, avgDowntimeDays: 0, totalCost: 100 });
    expect(p.byMonth).toEqual([{ month: '2026-10', label: 'Oct 26', incidents: 1, major: 1, minor: 0, unrated: 0 }]);
    expect(p.drivers[0]).toMatchObject({ driver: 'Tan', incidents: 1 });
    expect(p.hotspots[0]).toMatchObject({ location: 'Changi Rd' });
    expect(p.costByMonth[0]).toMatchObject({ label: 'Oct 26', OD: 100, total: 100 });
  });
});
