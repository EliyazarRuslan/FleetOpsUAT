import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => {
  const state = { recordset: [] as unknown[], queries: [] as string[] };
  const request = () => {
    const req = {
      input: vi.fn(() => req),
      query: vi.fn(async (text: string) => {
        state.queries.push(text);
        return { recordset: state.recordset, rowsAffected: [0] };
      }),
    };
    return req;
  };
  const pool = { request: vi.fn(request) };
  return { state, pool };
});

vi.mock('@/lib/db', () => ({
  getPool: vi.fn(async () => db.pool),
  getReadPool: vi.fn(async () => db.pool),
  sql: { Int: 'Int', VarChar: () => 'VarChar', NVarChar: () => 'NVarChar' },
}));

import { listActionsByInstance, listOpenInstances } from './repository';
import { resolveObjectLabels } from './objectLabels';

const EMAIL_FALLBACK = "COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), u.email)";

beforeEach(() => {
  db.state.recordset = [];
  db.state.queries = [];
});

describe('listOpenInstances initiator name', () => {
  it('falls back to the email when full_name is blank', async () => {
    await listOpenInstances();
    expect(db.state.queries[0]).toContain(`${EMAIL_FALLBACK} AS initiator_name`);
  });
});

describe('listActionsByInstance actor name', () => {
  it('falls back to the email when full_name is blank', async () => {
    await listActionsByInstance(1);
    expect(db.state.queries[0]).toContain(`${EMAIL_FALLBACK} AS actor_name`);
  });
});

describe('resolveObjectLabels requester', () => {
  it('resolves a stored numeric user id to the user display name at read time', async () => {
    db.state.recordset = [
      { id: 'J1', vehicle_number: 'SBA1234A', detail_id: 'D1', job_scope: '', company: '', reopen_requested_by: 'Jane Tan' },
    ];
    const labels = await resolveObjectLabels([{ objectType: 'DETAILING_REOPEN', objectId: 'J1' }]);
    const text = db.state.queries[0];
    expect(text).toContain('LEFT JOIN users ru ON ru.id = TRY_CAST(j.reopen_requested_by AS INT)');
    expect(text).toMatch(/COALESCE\(NULLIF\(LTRIM\(RTRIM\(ru\.full_name\)\), ''\), ru\.email, .*\) AS reopen_requested_by/);
    expect(labels.get('DETAILING_REOPEN:J1')?.requestedBy).toBe('Jane Tan');
  });
});
