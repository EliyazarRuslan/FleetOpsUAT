import { beforeEach, describe, expect, it, vi } from 'vitest';
import { callsMatching, db, onSql, resetDb } from '../__fixtures__/fakeDb';

vi.mock('@/lib/db', async () => (await import('../__fixtures__/fakeDb')).dbModule);

import { resetAccidentManagementSchemaCache } from '../schema';
import { getIncidentCase, incidentHeader, updateIncidentCase } from './caseDetail';

const ACTOR = { userId: 7 };

beforeEach(() => {
  resetDb();
  resetAccidentManagementSchemaCache();
});

describe('getIncidentCase', () => {
  it('maps the row; legacy rows and missing ids are NOT_FOUND', async () => {
    onSql(/SELECT id, incident_no/, (i) => (i.id === 'c1'
      ? [{ id: 'c1', incident_no: 'ACC-2026-00009', vehicle_number: 'SBA1234A', status: 'IN_WORKSHOP', severity: 'MAJOR', insurer: 'NTUC', days_down: 3, created_at: new Date(0), updated_at: new Date(0) }]
      : i.id === 'legacy' ? [{ id: 'legacy', incident_no: null }] : []));
    const dto = await getIncidentCase('c1');
    expect(dto).toMatchObject({ incidentNo: 'ACC-2026-00009', status: 'IN_WORKSHOP', insurance: { insurer: 'NTUC', policyNo: null }, daysDown: 3 });
    await expect(getIncidentCase('legacy')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(getIncidentCase('nope')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(incidentHeader('legacy')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('updateIncidentCase', () => {
  beforeEach(() => {
    onSql(/WITH \(UPDLOCK, HOLDLOCK\)/, [{ incident_no: 'ACC-2026-00009', insurer: 'NTUC', claim_status: null, surveyor_at: null }]);
  });

  it('updates only changed columns in one transaction, with a FIELD event each', async () => {
    const changed = await updateIncidentCase('c1', { insurer: 'NTUC', claimStatus: 'SUBMITTED', surveyorAt: '2026-10-22T09:30' }, ACTOR);
    expect(changed).toEqual(['surveyorAt', 'claimStatus']);
    const update = callsMatching(/UPDATE fc_accident_cases SET/)[0];
    expect(update.sql).toContain('surveyor_at = CONVERT(DATETIME2, @surveyorAt, 126), claim_status = @claimStatus, updated_at = GETDATE()');
    expect(update.sql).not.toContain('insurer');
    expect(update.inputs.surveyorAt).toBe('2026-10-22T09:30:00.000'); // SGT wall time, whatever the process TZ
    const events = callsMatching(/INSERT INTO fc_accident_events/).map((c) => c.inputs);
    expect(events).toEqual([
      expect.objectContaining({ kind: 'FIELD', from_value: null, to_value: '2026-10-22T01:30:00.000Z', note: 'Surveyor', actor_user_id: 7 }),
      expect.objectContaining({ kind: 'FIELD', from_value: null, to_value: 'SUBMITTED', note: 'Claim status' }),
    ]);
    expect(events.every(Boolean)).toBe(true);
    expect([db.begins, db.commits]).toEqual([1, 1]);
  });

  it('a no-op edit writes nothing; bad input is INVALID before any read', async () => {
    expect(await updateIncidentCase('c1', { insurer: 'NTUC' }, ACTOR)).toEqual([]);
    expect(callsMatching(/UPDATE fc_accident_cases/)).toHaveLength(0);
    await expect(updateIncidentCase('c1', { status: 'CLOSED' }, ACTOR)).rejects.toMatchObject({ code: 'INVALID' });
    await expect(updateIncidentCase('c1', { coverage: 'EVERYTHING' }, ACTOR)).rejects.toMatchObject({ code: 'INVALID' });
  });

  it('"Statement filed" can only be set once the case has a signed statement (L6)', async () => {
    onSql(/FROM fc_accident_reports WHERE case_id = @id AND status = 'SIGNED'/, []);
    await expect(updateIncidentCase('c1', { reportFiledAt: '2026-10-22T09:30' }, ACTOR)).rejects.toMatchObject({ code: 'INVALID' });
    expect(callsMatching(/UPDATE fc_accident_cases/)).toHaveLength(0);
    onSql(/FROM fc_accident_reports WHERE case_id = @id AND status = 'SIGNED'/, [{ one: 1 }]);
    expect(await updateIncidentCase('c1', { reportFiledAt: '2026-10-22T09:30' }, ACTOR)).toEqual(['reportFiledAt']);
  });

  it('legacy case: NOT_FOUND and rolled back', async () => {
    onSql(/WITH \(UPDLOCK, HOLDLOCK\)/, [{ incident_no: null }]);
    await expect(updateIncidentCase('legacy', { insurer: 'AIG' }, ACTOR)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(db.rollbacks).toBe(1);
  });
});
