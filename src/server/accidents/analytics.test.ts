import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  requireSchema: vi.fn(),
  results: [] as unknown[][],
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
}));
vi.mock('./txn', () => ({ requireAccidentSchema: m.requireSchema }));
vi.mock('@/lib/db', () => ({
  getReadPool: async () => ({
    request: () => {
      const inputs: Record<string, unknown> = {};
      const r = {
        input(n: string, _t: unknown, v: unknown) { inputs[n] = v; return r; },
        query: async (q: string) => { m.calls.push({ sql: q, inputs }); return { recordset: m.results.shift() ?? [] }; },
      };
      return r;
    },
  }),
  sql: { VarChar: () => 'VarChar' },
}));

import { loadIncidentFacts, toFacts } from './analytics';

const CASE = {
  id: 'c1', incident_no: 'ACC-2026-00001', vehicle_number: 'SBA1A', severity: 'MAJOR', status: 'CLOSED', driver_name: 'Tan',
  started_on: '2026-10-01', ended_on: '2026-10-11', downtime_days: 10, location: 'Changi Rd',
};

beforeEach(() => {
  m.calls.length = 0;
  m.results = [];
  m.requireSchema.mockResolvedValue(undefined);
});

describe('loadIncidentFacts', () => {
  it('refuses without the schema (typed 503 from requireAccidentSchema)', async () => {
    m.requireSchema.mockRejectedValue(new Error('SCHEMA'));
    await expect(loadIncidentFacts({ from: '2026-10-01', to: '2026-10-31' })).rejects.toThrow('SCHEMA');
    expect(m.calls).toHaveLength(0);
  });

  it('two bound reads: incident cases in the window (+ signed-statement location) and live cost lines', async () => {
    m.results = [[CASE], [{ case_id: 'c1', claim_type: 'OD', amount: '120.50' }]];
    const facts = await loadIncidentFacts({ from: '2026-10-01', to: '2026-10-31' });
    expect(m.calls).toHaveLength(2);
    for (const c of m.calls) {
      expect(c.inputs).toEqual({ from: '2026-10-01', to: '2026-10-31' });
      expect(c.sql).toContain('c.incident_no IS NOT NULL');
    }
    expect(m.calls[0].sql).toContain("JSON_VALUE(r.form_data, '$.accident.location')");
    expect(m.calls[0].sql).toContain("r.status = 'SIGNED'");
    expect(m.calls[1].sql).toContain('k.deleted_at IS NULL');
    expect(facts[0]).toMatchObject({ caseId: 'c1', severity: 'MAJOR', downtimeDays: 10, costs: { OD: 120.5 } });
  });
});

describe('toFacts', () => {
  it('open cases have no downtime; unknown claim types and severities are dropped', () => {
    const [f] = toFacts(
      [{ ...CASE, severity: 'WEIRD', ended_on: null, downtime_days: null }],
      [{ case_id: 'c1', claim_type: 'OD', amount: 1 }, { case_id: 'c1', claim_type: 'OD', amount: '2.25' }, { case_id: 'c1', claim_type: 'XX', amount: 9 }],
    );
    expect(f).toMatchObject({ severity: null, endedOn: null, downtimeDays: null, costs: { OD: 3.25 } });
  });

  it('negative downtime (ended before it started) is no downtime at all', () => {
    const [f] = toFacts([{ ...CASE, ended_on: '2026-09-28', downtime_days: -3 }], []);
    expect(f.downtimeDays).toBeNull();
  });
});
