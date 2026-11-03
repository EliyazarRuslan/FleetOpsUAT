import { beforeEach, describe, expect, it, vi } from 'vitest';
import { callsMatching, onSql, resetDb } from '../__fixtures__/fakeDb';

vi.mock('@/lib/db', async () => (await import('../__fixtures__/fakeDb')).dbModule);

import { resetAccidentManagementSchemaCache } from '../schema';
import { exportIncidents, incidentWhere, listIncidents } from './incidents';

beforeEach(() => {
  resetDb();
  resetAccidentManagementSchemaCache();
});

describe('incidentWhere', () => {
  it('always limits to incident cases; binds every filter value', () => {
    const { clauses, binds } = incidentWhere({ status: 'TOWED', severity: 'MAJOR', claimStatus: 'DISPUTED', q: 'SBA' });
    expect(clauses[0]).toBe('c.incident_no IS NOT NULL');
    expect(clauses.join(' ')).not.toContain('SBA');
    expect(binds.map((b) => [b.name, b.value])).toEqual([
      ['status', 'TOWED'], ['severity', 'MAJOR'], ['claim_status', 'DISPUTED'], ['q', '%SBA%'],
    ]);
  });

  it('OPEN means not closed; dates are SGT day bounds; LIKE wildcards in the search are escaped', () => {
    const { clauses, binds } = incidentWhere({ status: 'OPEN', from: '2026-10-01', to: '2026-10-31', q: '50%_[' });
    expect(clauses).toContain("c.status <> 'CLOSED'");
    expect(binds.find((b) => b.name === 'from')?.value).toEqual(new Date('2026-09-30T16:00:00.000Z'));
    expect(binds.find((b) => b.name === 'q')?.value).toBe('%50[%][_][[]%');
  });
});

describe('listIncidents', () => {
  it('pages, totals, counts per status and maps rows (days down never negative)', async () => {
    onSql(/OFFSET @offset/, [{
      id: 'c1', incident_no: 'ACC-2026-00001', vehicle_number: 'SBA1234A', status: 'TOWED', severity: 'MAJOR',
      claim_status: null, insurer: 'NTUC', workshop: null, accident_at: new Date('2026-10-20T00:00:00Z'),
      updated_at: new Date('2026-10-21T00:00:00Z'), days_down: -1,
    }]);
    onSql(/COUNT\(\*\) AS total/, [{ total: 31 }]);
    onSql(/GROUP BY status/, [{ status: 'TOWED', cnt: 2 }, { status: 'CLOSED', cnt: 5 }]);
    const out = await listIncidents({ page: 2, status: 'TOWED' });
    expect(out.total).toBe(31);
    expect(out.counts).toEqual({ TOWED: 2, CLOSED: 5 });
    expect(out.rows[0]).toMatchObject({ incidentNo: 'ACC-2026-00001', daysDown: 0, accidentAt: '2026-10-20T00:00:00.000Z' });
    const page = callsMatching(/OFFSET @offset/)[0];
    expect(page.inputs).toMatchObject({ offset: 25, take: 25, status: 'TOWED' });
    expect(page.tx).toBe(false);
  });

  it('export reads every filtered row up to the cap', async () => {
    await exportIncidents({ severity: 'MINOR' });
    expect(callsMatching(/SELECT TOP \(@take\)/)[0].inputs).toMatchObject({ take: 5000, severity: 'MINOR' });
  });

  it('no schema: 503 SCHEMA before any read', async () => {
    onSql(/OBJECT_ID\('fc_accident_incident_counters'\) IS NOT NULL/, [{ ready: 0 }]);
    await expect(listIncidents({ page: 1 })).rejects.toMatchObject({ code: 'SCHEMA' });
    expect(callsMatching(/fc_accident_cases c/)).toHaveLength(0);
  });
});
