import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IncidentFact } from '@/lib/accidents/analytics';

const m = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('@/server/accidents/analytics', () => ({ loadIncidentFacts: m.load }));

import { ACCIDENT_REPORTS } from './accidents';
import { REPORTS, activeReports, getReport, reportCatalog } from '../index';

const RANGE = { from: '2026-09-01', to: '2026-10-31' };
const FACTS: IncidentFact[] = [
  { caseId: 'c1', incidentNo: 'ACC-2026-00001', vehicle: 'SBA1A', severity: 'MAJOR', status: 'CLOSED', driver: 'Tan', startedOn: '2026-10-02', endedOn: '2026-10-12', downtimeDays: 10, location: 'Changi Rd', costs: { OD: 900, TP: 100 } },
  { caseId: 'c2', incidentNo: 'ACC-2026-00002', vehicle: 'SBB2B', severity: 'MINOR', status: 'REPORTED', driver: 'Tan', startedOn: '2026-09-15', endedOn: null, downtimeDays: null, location: 'changi road', costs: {} },
];

afterEach(() => vi.unstubAllEnvs());

describe('accident reports — registry gate', () => {
  it('flag off: not offered, not resolvable, base registry untouched', () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', '');
    expect(activeReports()).toBe(REPORTS);
    expect(getReport('accident-frequency')).toBeUndefined();
    expect(reportCatalog().some((r) => r.key.startsWith('accident-'))).toBe(false);
  });

  it('flag on: the five accident reports join the management group, keys unique', () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
    const keys = activeReports().map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(ACCIDENT_REPORTS.map((r) => r.key)).toEqual([
      'accident-frequency', 'accident-high-risk-drivers', 'accident-hotspots', 'accident-repair-downtime', 'accident-cost-by-claim-type',
    ]);
    for (const r of ACCIDENT_REPORTS) {
      expect(r.group).toBe('management');
      expect(getReport(r.key)).toBe(r);
      expect(reportCatalog().find((c) => c.key === r.key)?.hasDashboard).toBe(true);
    }
  });
});

describe('accident reports — builds and viz references', () => {
  it.each(ACCIDENT_REPORTS.map((r) => [r.key] as const))('%s', async (key) => {
    m.load.mockResolvedValue(FACTS);
    const report = ACCIDENT_REPORTS.find((r) => r.key === key)!;
    const { sheets } = await report.build(RANGE);
    const byName = new Map(sheets.map((s) => [s.name, new Set(s.columns.map((c) => c.key))]));
    const has = (sheet: string, col?: string) => {
      const columns = byName.get(sheet);
      expect(columns, `${key}: missing sheet ${sheet}`).toBeDefined();
      if (col) expect(columns?.has(col), `${key}: ${sheet}.${col}`).toBe(true);
    };
    for (const k of report.viz?.kpis ?? []) has(k.sheet, k.column);
    for (const c of report.viz?.charts ?? []) {
      has(c.sheet, c.x);
      for (const y of Array.isArray(c.y) ? c.y : [c.y]) has(c.sheet, y);
    }
    has(report.viz?.tableSheet ?? '');
  });

  it('drivers read the 12 months ending on the range end', async () => {
    m.load.mockResolvedValue(FACTS);
    const { sheets } = await getReportUnsafe('accident-high-risk-drivers').build(RANGE);
    expect(m.load).toHaveBeenLastCalledWith({ from: '2025-11-01', to: '2026-10-31' });
    expect(sheets[0].rows).toEqual([{ driver: 'Tan', incidents: 2, major: 1, vehicles: 'SBA1A, SBB2B', lastIncident: '02/10/2026' }]);
  });

  it('hotspots group the two spellings of Changi Road', async () => {
    m.load.mockResolvedValue(FACTS);
    const { sheets } = await getReportUnsafe('accident-hotspots').build(RANGE);
    expect(sheets[0].rows).toEqual([{ location: 'Changi Rd', incidents: 2, major: 1, vehicles: 'SBA1A, SBB2B' }]);
  });

  it('cost by month carries every claim type and a total', async () => {
    m.load.mockResolvedValue(FACTS);
    const { sheets } = await getReportUnsafe('accident-cost-by-claim-type').build(RANGE);
    expect(sheets[0].rows[1]).toEqual({ label: 'Oct 2026', month: '2026-10', total: 1000, OD: 900, TP: 100, CASH: 0, PRIVATE: 0, WINDSCREEN: 0 });
  });
});

function getReportUnsafe(key: string) {
  const r = ACCIDENT_REPORTS.find((x) => x.key === key);
  if (!r) throw new Error(key);
  return r;
}
