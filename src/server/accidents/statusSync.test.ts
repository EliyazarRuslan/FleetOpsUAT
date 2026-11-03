import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
import { callsMatching, db, onSql, resetDb } from './__fixtures__/fakeDb';
import { resetAccidentManagementSchemaCache } from './schema';
import { completeAccidentRepairForJob, linkIncidentWorkshopJob, syncIncidentStatus } from './statusSync';

const actor = { userId: 9 };
const SCHEMA = /OBJECT_ID\('fc_accident_incident_counters'\) IS NOT NULL/;
const LOCK = /FROM fc_accident_cases WITH \(UPDLOCK, HOLDLOCK\) WHERE id = @id/;
const UPDATE = /UPDATE fc_accident_cases\s+SET/;
const EVENT = /INSERT INTO fc_accident_events/;

function noSchema() {
  onSql(SCHEMA, [{ ready: 0 }]);
  vi.spyOn(console, 'error').mockImplementation(() => {});
}

beforeEach(() => {
  resetDb();
  resetAccidentManagementSchemaCache();
  vi.restoreAllMocks();
});

describe('syncIncidentStatus', () => {
  const caseRow = (status: string | null, section: string | null) =>
    onSql(LOCK, [{ status, section, incident_no: status ? 'ACC-2026-00001' : null }]);

  it('does nothing while the schema is missing', async () => {
    noSchema();
    expect(await syncIncidentStatus('a1', actor, 'x')).toBeNull();
    expect(db.begins).toBe(0);
    expect(callsMatching(UPDATE)).toHaveLength(0);
  });

  it('leaves a legacy row (status NULL) alone', async () => {
    caseRow(null, 'Repair Completed');
    expect(await syncIncidentStatus('a1', actor, 'x')).toBeNull();
    expect(callsMatching(UPDATE)).toHaveLength(0);
    expect(callsMatching(EVENT)).toHaveLength(0);
  });

  it('a register move into Repair Done takes an incident case to QC, never CLOSED', async () => {
    caseRow('IN_WORKSHOP', 'Repair Completed');
    expect(await syncIncidentStatus('a1', actor, 'Register: REPAIR_DONE')).toBe('QC');
    const update = callsMatching(UPDATE)[0];
    expect(update.tx).toBe(true);
    expect(update.inputs).toMatchObject({ id: 'a1', status: 'QC' });
    expect(update.sql).not.toContain('cleared_at');
    expect(update.sql).not.toMatch(/section\s*=/);
    expect(callsMatching(EVENT)[0].inputs).toMatchObject({
      kind: 'STATUS', from_value: 'IN_WORKSHOP', to_value: 'QC', note: 'Register: REPAIR_DONE', actor_user_id: 9,
    });
    expect(callsMatching(LOCK)[0].tx).toBe(true);
    expect(db.commits).toBe(1);
  });

  it('QC survives Mark Billed and a section re-save (no write, no event)', async () => {
    caseRow('QC', 'Case done and To Close MX');
    expect(await syncIncidentStatus('a1', actor, 'Register: MARK_BILLED')).toBe('QC');
    caseRow('QC', 'Claiming TP');
    expect(await syncIncidentStatus('a1', actor, 'Register group: Claiming TP')).toBe('QC');
    expect(callsMatching(UPDATE)).toHaveLength(0);
    expect(callsMatching(EVENT)).toHaveLength(0);
  });

  it('CLOSE_MX by a set-status holder (allowClose) closes it, with the closure stamps', async () => {
    caseRow('QC', 'Case done and MX Closed');
    expect(await syncIncidentStatus('a1', actor, 'Register: CLOSE_MX', { allowClose: true })).toBe('CLOSED');
    const update = callsMatching(UPDATE)[0];
    expect(update.sql).toContain('cleared_at = COALESCE(cleared_at, GETDATE())');
    expect(update.sql).toContain('repair_done_at = COALESCE(repair_done_at, GETDATE())');
  });

  it('a reopen clears the closure stamps', async () => {
    caseRow('CLOSED', 'Active Backlog');
    expect(await syncIncidentStatus('a1', actor, 'Register: REOPEN')).toBe('REPORTED');
    const sqlText = callsMatching(UPDATE)[0].sql;
    for (const c of ['cleared_at', 'repair_done_at', 'billed_at', 'mx_closed_at']) expect(sqlText).toContain(`${c} = NULL`);
  });

  it('moving into the workshop band stamps date_in_workshop', async () => {
    caseRow('TOWED', 'In Workshop');
    expect(await syncIncidentStatus('a1', actor, 'x')).toBe('IN_WORKSHOP');
    expect(callsMatching(UPDATE)[0].sql).toContain('date_in_workshop = COALESCE(date_in_workshop, GETDATE())');
  });

  it('is idempotent: a status that already agrees with the band writes nothing', async () => {
    caseRow('QC', 'In Workshop');
    expect(await syncIncidentStatus('a1', actor, 'x')).toBe('QC');
    expect(callsMatching(UPDATE)).toHaveLength(0);
    expect(callsMatching(EVENT)).toHaveLength(0);
    expect(db.commits).toBe(1);
  });
});

describe('linkIncidentWorkshopJob', () => {
  it('links the job only onto an incident case with no job yet', async () => {
    await linkIncidentWorkshopJob('a1', 'ws-1');
    const update = callsMatching(UPDATE)[0];
    expect(update.inputs).toEqual({ id: 'a1', job: 'ws-1' });
    expect(update.sql).toMatch(/workshop_job_id = @job/);
    expect(update.sql).toMatch(/status IS NOT NULL/);
    expect(update.sql).toMatch(/workshop_job_id IS NULL/);
  });

  it('does nothing while the schema is missing', async () => {
    noSchema();
    await linkIncidentWorkshopJob('a1', 'ws-1');
    expect(callsMatching(UPDATE)).toHaveLength(0);
  });
});

describe('completeAccidentRepairForJob', () => {
  const LEGACY = /WHERE vehicle_number = @vn AND \(section IS NULL OR section <> 'Repair Completed'\)/;
  const PICK = /SELECT id, status FROM fc_accident_cases WITH \(UPDLOCK, HOLDLOCK\)/;

  it('schema absent: runs exactly the legacy plate-wide UPDATE', async () => {
    noSchema();
    await completeAccidentRepairForJob('ws-1', 'SBA1234A', actor);
    const updates = callsMatching(UPDATE);
    expect(updates).toHaveLength(1);
    expect(updates[0].sql).toMatch(LEGACY);
    expect(updates[0].sql).not.toMatch(/incident_no/);
    expect(updates[0].inputs).toEqual({ vn: 'SBA1234A' });
    expect(db.begins).toBe(0);
  });

  it('schema present: legacy rows by plate, unchanged', async () => {
    await completeAccidentRepairForJob('ws-1', 'SBA1234A', actor);
    const legacy = callsMatching(UPDATE)[0];
    expect(legacy.sql).toMatch(/incident_no IS NULL/);
    expect(legacy.sql).toMatch(/SET section = 'Repair Completed', updated_at = GETDATE\(\)/);
    expect(legacy.inputs).toEqual({ vn: 'SBA1234A' });
  });

  it('picks incident cases linked to this job, else unlinked ones of the plate already in the workshop — never another job’s, never a new case', async () => {
    await completeAccidentRepairForJob('ws-1', 'SBA1234A', actor);
    const pick = callsMatching(PICK)[0];
    expect(pick.tx).toBe(true);
    expect(pick.inputs).toEqual({ job: 'ws-1', vn: 'SBA1234A' });
    expect(pick.sql).toMatch(/incident_no IS NOT NULL/);
    expect(pick.sql).toMatch(/workshop_job_id = @job AND status NOT IN \('QC', 'CLOSED'\)/);
    expect(pick.sql).toMatch(/vehicle_number = @vn AND workshop_job_id IS NULL AND status IN \('IN_WORKSHOP', 'UNDER_REPAIR'\)/);
  });

  it('moves each picked case to QC through the allowed pipeline steps (register section Repair Completed)', async () => {
    onSql(PICK, [{ id: 'i1', status: 'UNDER_REPAIR' }, { id: 'i2', status: 'IN_WORKSHOP' }, { id: 'i3', status: 'REPORTED' }]);
    await completeAccidentRepairForJob('ws-1', 'SBA1234A', actor);
    const moves = callsMatching(/UPDATE fc_accident_cases SET section = @section, status = @status/);
    expect(moves.map((c) => c.inputs)).toEqual([
      { id: 'i1', section: 'Repair Completed', status: 'QC' },
      { id: 'i2', section: 'Repair Completed', status: 'UNDER_REPAIR' },
      { id: 'i2', section: 'Repair Completed', status: 'QC' },
      { id: 'i3', section: 'Repair Completed', status: 'IN_WORKSHOP' },
      { id: 'i3', section: 'Repair Completed', status: 'UNDER_REPAIR' },
      { id: 'i3', section: 'Repair Completed', status: 'QC' },
    ]);
    for (const m of moves) {
      expect(m.sql).not.toContain('cleared_at');
      expect(m.sql).not.toContain('repair_done_at');
    }
    const events = callsMatching(EVENT).map((e) => e.inputs);
    expect(events.map((e) => [e.case_id, e.from_value, e.to_value])).toEqual([
      ['i1', 'UNDER_REPAIR', 'QC'],
      ['i2', 'IN_WORKSHOP', 'UNDER_REPAIR'], ['i2', 'UNDER_REPAIR', 'QC'],
      ['i3', 'REPORTED', 'IN_WORKSHOP'], ['i3', 'IN_WORKSHOP', 'UNDER_REPAIR'], ['i3', 'UNDER_REPAIR', 'QC'],
    ]);
    expect(events[0]).toMatchObject({ note: 'Workshop job ws-1 completed', actor_user_id: 9 });
    expect(db.commits).toBe(1);
  });

  it('no matching incident case: only the legacy update runs', async () => {
    await completeAccidentRepairForJob('ws-1', 'SBA1234A', actor);
    expect(callsMatching(UPDATE)).toHaveLength(1);
    expect(callsMatching(EVENT)).toHaveLength(0);
  });
});
