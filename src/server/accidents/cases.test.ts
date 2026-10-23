import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
import { callsMatching, db, onSql, resetDb, sqlError } from './__fixtures__/fakeDb';
import { createCase, transitionStatus } from './cases';
import { AccidentError } from './errors';
import { resetAccidentManagementSchemaCache } from './schema';

const actor = { userId: 9 };
const MERGE = /MERGE fc_accident_incident_counters/;
const INSERT_CASE = /INSERT INTO fc_accident_cases/;
const EVENT = /INSERT INTO fc_accident_events/;

async function rejects(p: Promise<unknown>, code: string) {
  const err = await p.catch((e) => e);
  expect(err).toBeInstanceOf(AccidentError);
  expect((err as AccidentError).code).toBe(code);
}

beforeEach(() => {
  resetDb();
  resetAccidentManagementSchemaCache();
  onSql(MERGE, [{ yr: 2026, last_no: 7 }]);
  onSql(/SELECT id FROM vehicles/, [{ id: 'veh-1' }]);
});

describe('createCase', () => {
  it('allocates the incident no., inserts the case and the REPORTED event in ONE transaction', async () => {
    const out = await createCase({ vehicleNo: 'sba1234a', severity: 'MAJOR' }, actor);
    expect(out.incidentNo).toBe('ACC-2026-00007');
    expect(out.id).toMatch(/^c[a-z0-9]+$/);
    for (const re of [MERGE, INSERT_CASE, EVENT]) expect(callsMatching(re)[0].tx).toBe(true);
    expect(db.commits).toBe(1);
    expect(db.rollbacks).toBe(0);
    const insert = callsMatching(INSERT_CASE)[0].inputs;
    expect(insert).toMatchObject({
      incident_no: 'ACC-2026-00007', status: 'REPORTED', section: 'Active Backlog', veh: 'SBA1234A',
      vid: 'veh-1', severity: 'MAJOR', remarks: 'Repair not done',
    });
    expect(callsMatching(EVENT)[0].inputs).toMatchObject({ kind: 'STATUS', from_value: null, to_value: 'REPORTED', actor_user_id: 9 });
  });

  it('allocates under an update lock held to commit (no duplicates under concurrency)', async () => {
    await createCase({ vehicleNo: 'SBA1234A' }, actor);
    const merge = callsMatching(MERGE)[0].sql;
    expect(merge).toMatch(/WITH \(UPDLOCK, HOLDLOCK\)/);
    expect(merge).toMatch(/OUTPUT inserted\.yr, inserted\.last_no/);
    expect(merge).toMatch(/YEAR\(GETDATE\(\)\)/);
  });

  it('writes the legacy free-text accident date in the register style (SGT)', async () => {
    await createCase({ vehicleNo: 'SBA1234A', accidentAt: '2026-10-22T00:15:00Z' }, actor);
    expect(callsMatching(INSERT_CASE)[0].inputs.doa).toBe('22/10/2026 0815HRS');
  });

  it('pins accident_at to Singapore wall time regardless of the process TZ (M5)', async () => {
    await createCase({ vehicleNo: 'SBA1234A', accidentAt: '2026-10-22T00:15:00Z' }, actor);
    const ins = callsMatching(INSERT_CASE)[0];
    expect(ins.inputs.accident_at).toBe('2026-10-22T08:15:00.000');
    expect(ins.sql).toContain('CONVERT(DATETIME2, @accident_at, 126)');
  });

  it('a failed insert rolls the counter back with it (no gap)', async () => {
    onSql(INSERT_CASE, sqlError(2627));
    await expect(createCase({ vehicleNo: 'SBA1234A' }, actor)).rejects.toThrow();
    expect(db.rollbacks).toBe(1);
    expect(db.commits).toBe(0);
  });

  it('a full year sequence is a typed error', async () => {
    onSql(MERGE, sqlError(547, 'CK_fc_accident_counters_no'));
    await rejects(createCase({ vehicleNo: 'SBA1234A' }, actor), 'SEQUENCE_EXHAUSTED');
  });

  it('validates before touching the database', async () => {
    await rejects(createCase({ vehicleNo: '<b>' } as never, actor), 'INVALID');
    expect(db.begins).toBe(0);
  });

  it('refuses while the schema is missing', async () => {
    onSql(/OBJECT_ID\('fc_accident_incident_counters'\) IS NOT NULL/, [{ ready: 0 }]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await rejects(createCase({ vehicleNo: 'SBA1234A' }, actor), 'SCHEMA');
    expect(db.begins).toBe(0);
  });
});

describe('transitionStatus', () => {
  const caseRow = (status: string | null, section: string | null) =>
    onSql(/FROM fc_accident_cases WITH \(UPDLOCK, HOLDLOCK\)/, [{ status, section, incident_no: status ? 'ACC-2026-00001' : null }]);
  const update = () => callsMatching(/UPDATE fc_accident_cases SET/)[0];

  it('moves status, writes the matching legacy section and logs a STATUS event', async () => {
    caseRow('REPORTED', 'AETOS (PENDING FOR ARRANGEMENT)');
    const out = await transitionStatus('a1', { to: 'IN_WORKSHOP', note: 'Checked in' }, actor);
    expect(out).toEqual({ status: 'IN_WORKSHOP', section: 'In Workshop' });
    expect(update().sql).toContain('date_in_workshop = COALESCE(date_in_workshop, GETDATE())');
    expect(update().inputs).toMatchObject({ status: 'IN_WORKSHOP', section: 'In Workshop' });
    expect(callsMatching(EVENT)[0].inputs).toMatchObject({ kind: 'STATUS', from_value: 'REPORTED', to_value: 'IN_WORKSHOP', note: 'Checked in' });
    expect(db.commits).toBe(1);
  });

  it('closing stamps cleared_at and repair_done_at', async () => {
    caseRow('QC', 'In Workshop');
    await transitionStatus('a1', { to: 'CLOSED' }, actor);
    expect(update().sql).toContain('cleared_at = COALESCE(cleared_at, GETDATE())');
    expect(update().sql).toContain('repair_done_at = COALESCE(repair_done_at, GETDATE())');
    expect(update().inputs.section).toBe('Repair Completed');
  });

  it('reopening clears the closure stamps', async () => {
    caseRow('CLOSED', 'Case done and MX Closed');
    await transitionStatus('a1', { to: 'REPORTED' }, actor);
    for (const c of ['cleared_at', 'repair_done_at', 'billed_at', 'mx_closed_at']) expect(update().sql).toContain(`${c} = NULL`);
    expect(update().inputs.section).toBe('Active Backlog');
  });

  it('rejects a skipped step, a legacy row and an unknown case without writing', async () => {
    caseRow('REPORTED', null);
    await rejects(transitionStatus('a1', { to: 'QC' }, actor), 'BAD_TRANSITION');
    caseRow(null, 'In Workshop');
    await rejects(transitionStatus('a1', { to: 'QC' }, actor), 'LEGACY_CASE');
    onSql(/FROM fc_accident_cases WITH \(UPDLOCK, HOLDLOCK\)/, []);
    await rejects(transitionStatus('a1', { to: 'TOWED' }, actor), 'NOT_FOUND');
    expect(callsMatching(/UPDATE fc_accident_cases SET/)).toHaveLength(0);
    expect(db.commits).toBe(0);
  });

  it('validates the requested status', async () => {
    await rejects(transitionStatus('a1', { to: 'FIXED' } as never, actor), 'INVALID');
  });
});
