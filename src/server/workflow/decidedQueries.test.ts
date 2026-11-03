import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => {
  const state = { recordset: [] as unknown[], queries: [] as string[], inputs: [] as unknown[][] };
  const request = () => {
    const req = {
      input: vi.fn((...args: unknown[]) => {
        state.inputs.push(args);
        return req;
      }),
      query: vi.fn(async (text: string) => {
        state.queries.push(text);
        return { recordset: state.recordset, rowsAffected: [0] };
      }),
    };
    return req;
  };
  return { state, pool: { request: vi.fn(request) } };
});

vi.mock('@/lib/db', () => ({
  getPool: vi.fn(async () => db.pool),
  getReadPool: vi.fn(async () => db.pool),
  sql: { Int: 'Int', VarChar: () => 'VarChar', NVarChar: () => 'NVarChar' },
}));

import { listDecidedByUser } from './decidedQueries';

beforeEach(() => {
  db.state.recordset = [];
  db.state.queries = [];
  db.state.inputs = [];
});

describe('listDecidedByUser', () => {
  it('reads only approve / reject actions taken by the user, newest first, with names', async () => {
    await listDecidedByUser(7);
    const text = db.state.queries[0];
    expect(text).toContain('a.actor_user_id = @userId');
    expect(text).toContain("a.action IN ('APPROVE', 'REJECT')");
    expect(text).toContain('ORDER BY a.created_at DESC, a.id DESC');
    expect(text).toContain("COALESCE(NULLIF(LTRIM(RTRIM(iu.full_name)), ''), iu.email) AS initiator_name");
    expect(db.state.inputs).toContainEqual(['userId', 'Int', 7]);
  });

  it('maps rows to decided items', async () => {
    db.state.recordset = [
      {
        action_id: 11, instance_id: 3, process_id: 1, object_type: 'DETAILING_REOPEN', object_id: 'J1',
        status: 'approved', initiated_by: 2, initiator_name: 'Jane Tan', created_at: '2026-10-01T01:00:00.000Z',
        decision: 'APPROVE', comment: 'ok', decided_at: '2026-10-02T01:00:00.000Z',
      },
    ];
    const [item] = await listDecidedByUser(7);
    expect(item).toEqual({
      actionId: 11, instanceId: 3, processId: 1, objectType: 'DETAILING_REOPEN', objectId: 'J1',
      status: 'approved', initiatedBy: 2, initiatorName: 'Jane Tan', createdAt: '2026-10-01T01:00:00.000Z',
      decision: 'APPROVE', comment: 'ok', decidedAt: '2026-10-02T01:00:00.000Z',
    });
  });
});
