import { describe, expect, it } from 'vitest';
import {
  accidentKpis, averageDowntime, costTrend, downtimeRows, frequencyByMonth, highRiskDrivers, hotspots, last12Months,
  loadWindow, monthsBetween, normalizeLocation, type IncidentFact,
} from './analytics';

let n = 0;
const fact = (over: Partial<IncidentFact> = {}): IncidentFact => {
  n += 1;
  return {
    caseId: `c${n}`, incidentNo: `ACC-2026-${String(n).padStart(5, '0')}`, vehicle: 'SBA1A', severity: 'MINOR', status: 'REPORTED',
    driver: 'Tan Ah Kow', startedOn: '2026-10-05', endedOn: null, downtimeDays: null, location: null, costs: {}, ...over,
  };
};
const OCT = { from: '2026-10-01', to: '2026-10-31' };
const Q3 = { from: '2026-08-01', to: '2026-10-31' };

describe('ranges', () => {
  it('monthsBetween spans a year end', () => {
    expect(monthsBetween({ from: '2025-11-15', to: '2026-02-01' })).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('last12Months is the 12 calendar months ending on `to`', () => {
    expect(last12Months('2026-10-23')).toEqual({ from: '2025-11-01', to: '2026-10-23' });
    expect(last12Months('2026-01-31')).toEqual({ from: '2025-02-01', to: '2026-01-31' });
  });

  it('loadWindow widens a short range to cover the driver year', () => {
    expect(loadWindow(OCT)).toEqual({ from: '2025-11-01', to: '2026-10-31' });
    expect(loadWindow({ from: '2024-01-01', to: '2026-10-31' })).toEqual({ from: '2024-01-01', to: '2026-10-31' });
  });
});

describe('frequencyByMonth', () => {
  it('fills every month and splits by severity; out-of-range facts are ignored', () => {
    const rows = frequencyByMonth([
      fact({ startedOn: '2026-08-02', severity: 'MAJOR' }),
      fact({ startedOn: '2026-10-05' }),
      fact({ startedOn: '2026-10-06', severity: null }),
      fact({ startedOn: '2026-07-31' }),
    ], Q3);
    expect(rows).toEqual([
      { month: '2026-08', incidents: 1, major: 1, minor: 0, unrated: 0 },
      { month: '2026-09', incidents: 0, major: 0, minor: 0, unrated: 0 },
      { month: '2026-10', incidents: 2, major: 0, minor: 1, unrated: 1 },
    ]);
  });
});

describe('highRiskDrivers', () => {
  it('groups names case/space-insensitively over 12 months, most incidents first', () => {
    const rows = highRiskDrivers([
      fact({ driver: 'Tan Ah Kow', vehicle: 'SBB2B', startedOn: '2026-03-01', severity: 'MAJOR' }),
      fact({ driver: ' tan  ah kow ', vehicle: 'SBA1A', startedOn: '2026-10-01' }),
      fact({ driver: 'Lim', startedOn: '2026-09-01' }),
      fact({ driver: 'Lim', startedOn: '2025-10-31' }), // outside the 12 months ending 2026-10-31
      fact({ driver: null }),
      fact({ driver: '   ' }),
    ], '2026-10-31');
    expect(rows).toEqual([
      { driver: 'Tan Ah Kow', incidents: 2, major: 1, vehicles: 'SBA1A, SBB2B', lastIncident: '2026-10-01' },
      { driver: 'Lim', incidents: 1, major: 0, vehicles: 'SBA1A', lastIncident: '2026-09-01' },
    ]);
  });
});

describe('normalizeLocation / hotspots', () => {
  it.each([
    ['Blk 123, Jurong West St 41, Singapore 640123', 'BLK 123 JURONG WEST STREET 41'],
    ['blk 123 jurong west street 41 S640123', 'BLK 123 JURONG WEST STREET 41'],
    ['PIE (Tuas) exit 30', 'PIE TUAS EXIT 30'],
    ['', ''],
    [null, ''],
  ])('%j → %j', (input, out) => expect(normalizeLocation(input)).toBe(out));

  it('groups spellings, names the group after the commonest one, ranks by incidents', () => {
    const rows = hotspots([
      fact({ location: 'Jurong West St 41', vehicle: 'SBB2B' }),
      fact({ location: 'Jurong West St 41' }),
      fact({ location: 'jurong west street 41, Singapore', severity: 'MAJOR' }),
      fact({ location: 'Changi Rd' }),
      fact({ location: null }),
      fact({ location: 'Changi Rd', startedOn: '2026-09-30' }),
    ], OCT);
    expect(rows).toEqual([
      { location: 'Jurong West St 41', incidents: 3, major: 1, vehicles: 'SBA1A, SBB2B' },
      { location: 'Changi Rd', incidents: 1, major: 0, vehicles: 'SBA1A' },
    ]);
  });
});

describe('downtime', () => {
  it('only finished repairs that started in range, longest first; average 1dp', () => {
    const rows = downtimeRows([
      fact({ incidentNo: 'A', endedOn: '2026-10-20', downtimeDays: 15 }),
      fact({ incidentNo: 'B', endedOn: '2026-10-08', downtimeDays: 3, severity: 'MAJOR' }),
      fact({ incidentNo: 'C' }),
      fact({ incidentNo: 'D', startedOn: '2026-09-01', endedOn: '2026-09-05', downtimeDays: 4 }),
    ], OCT);
    expect(rows.map((r) => [r.incidentNo, r.days, r.severity])).toEqual([['A', 15, 'MINOR'], ['B', 3, 'MAJOR']]);
    expect(averageDowntime(rows)).toBe(9);
    expect(averageDowntime([])).toBe(0);
  });

  it('a repair that "ended" before it started (bad dates) is excluded, not counted as 0 days', () => {
    const rows = downtimeRows([
      fact({ incidentNo: 'A', endedOn: '2026-10-20', downtimeDays: 10 }),
      fact({ incidentNo: 'X', endedOn: '2026-10-01', downtimeDays: -4 }),
    ], OCT);
    expect(rows.map((r) => r.incidentNo)).toEqual(['A']);
    expect(averageDowntime(rows)).toBe(10);
  });
});

describe('costTrend / kpis', () => {
  const facts = [
    fact({ costs: { OD: 1000.1, TP: 200 }, status: 'CLOSED', endedOn: '2026-10-09', downtimeDays: 4 }),
    fact({ costs: { WINDSCREEN: 300 }, severity: 'MAJOR' }),
    fact({ startedOn: '2026-09-02', costs: { OD: 50 } }),
  ];

  it('per month by claim type, money to the cent', () => {
    const [oct] = costTrend(facts, OCT);
    expect(oct).toEqual({ month: '2026-10', total: 1500.1, OD: 1000.1, TP: 200, CASH: 0, PRIVATE: 0, WINDSCREEN: 300 });
  });

  it('headline figures for the window', () => {
    expect(accidentKpis(facts, OCT)).toEqual({ incidents: 2, major: 1, open: 1, avgDowntimeDays: 4, totalCost: 1500.1 });
  });
});
