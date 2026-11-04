import { beforeEach, describe, expect, it, vi } from 'vitest';

type Bound = { type: unknown; value: unknown };

const m = vi.hoisted(() => ({
  getPool: vi.fn(),
  getReadPool: vi.fn(),
  hasSchema: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  getReadPool: m.getReadPool,
  sql: {
    NVarChar: (n: number) => `NVarChar(${n})`,
    VarChar: (n: number) => `VarChar(${n})`,
    Int: 'Int',
  },
}));
vi.mock('./schema', () => ({ hasPreopenQcSchema: m.hasSchema }));

import { listPreopenEvents, recordPreopenEvent } from './events';
import type { Exec } from './txn';

function recorder(recordset: unknown[] = []) {
  const inputs: Record<string, Bound> = {};
  const query = vi.fn().mockResolvedValue({ recordset });
  const request = {
    input(name: string, type: unknown, value: unknown) {
      inputs[name] = { type, value };
      return request;
    },
    query,
  };
  return { inputs, query, request };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.hasSchema.mockResolvedValue(true);
});

describe('recordPreopenEvent', () => {
  it('binds every value with the column types and stores the mobile actor', async () => {
    const r = recorder();
    const exec = (() => r.request) as unknown as Exec;
    await recordPreopenEvent(exec, { checkId: 'c-1', plate: ' sgx 1234 a ', kind: 'QC_PASS', from: 'READY_FOR_QC', to: 'QC_PASSED', note: 'ok' }, { mobileUserId: 'mu-1' });
    expect(r.query).toHaveBeenCalledTimes(1);
    expect(String(r.query.mock.calls[0][0])).toMatch(/INSERT INTO fc_preopen_events \(check_id, vehicle_number, kind, from_value, to_value, note, actor_user_id, actor_mobile_user_id\)/);
    expect(r.inputs).toEqual({
      check_id: { type: 'NVarChar(100)', value: 'c-1' },
      vehicle_number: { type: 'NVarChar(50)', value: 'SGX1234A' },
      kind: { type: 'VarChar(20)', value: 'QC_PASS' },
      from_value: { type: 'NVarChar(200)', value: 'READY_FOR_QC' },
      to_value: { type: 'NVarChar(200)', value: 'QC_PASSED' },
      note: { type: 'NVarChar(1000)', value: 'ok' },
      actor_user_id: { type: 'Int', value: null },
      actor_mobile_user_id: { type: 'NVarChar(100)', value: 'mu-1' },
    });
  });

  it('accepts a plate-only event (no check), stores the web actor and nulls missing text', async () => {
    const r = recorder();
    await recordPreopenEvent((() => r.request) as unknown as Exec, { checkId: null, plate: 'SBA1A', kind: 'OVERRIDE' }, { userId: 7 });
    expect(r.inputs.check_id.value).toBeNull();
    expect(r.inputs.from_value.value).toBeNull();
    expect(r.inputs.to_value.value).toBeNull();
    expect(r.inputs.note.value).toBeNull();
    expect(r.inputs.actor_user_id.value).toBe(7);
    expect(r.inputs.actor_mobile_user_id.value).toBeNull();
  });

  it('clips long text to the column sizes instead of throwing', async () => {
    const r = recorder();
    await recordPreopenEvent((() => r.request) as unknown as Exec,
      { checkId: 'c-1', plate: 'SBA1A', kind: 'STATUS', from: 'x'.repeat(300), to: 'y'.repeat(250), note: 'n'.repeat(1500) }, {});
    expect((r.inputs.from_value.value as string).length).toBe(200);
    expect((r.inputs.to_value.value as string).length).toBe(200);
    expect((r.inputs.note.value as string).length).toBe(1000);
    expect(r.inputs.actor_user_id.value).toBeNull();
    expect(r.inputs.actor_mobile_user_id.value).toBeNull();
  });
});

describe('listPreopenEvents', () => {
  it('reads the trail on the read pool, oldest first, with the actor name', async () => {
    const r = recorder([{
      id: '5', check_id: 'c-1', vehicle_number: 'SBA1A', kind: 'QC_FAIL', from_value: 'READY_FOR_QC', to_value: 'QC_FAILED',
      note: 'tyre', actor_user_id: 2, actor_mobile_user_id: null, actor_name: 'Siti', at: new Date(0),
    }]);
    m.getReadPool.mockResolvedValue({ request: () => r.request });
    expect(await listPreopenEvents('c-1')).toEqual([{
      id: 5, checkId: 'c-1', plate: 'SBA1A', kind: 'QC_FAIL', from: 'READY_FOR_QC', to: 'QC_FAILED', note: 'tyre',
      actorUserId: 2, actorMobileUserId: null, actorName: 'Siti', at: new Date(0),
    }]);
    expect(m.getPool).not.toHaveBeenCalled();
    expect(r.inputs.check_id).toEqual({ type: 'NVarChar(100)', value: 'c-1' });
    const text = String(r.query.mock.calls[0][0]);
    expect(text).toMatch(/FROM fc_preopen_events e/);
    expect(text).toMatch(/LEFT JOIN users u ON u\.id = e\.actor_user_id/);
    expect(text).toMatch(/LEFT JOIN mobile_users mu ON mu\.id = e\.actor_mobile_user_id/);
    expect(text).toMatch(/COALESCE\(NULLIF\(u\.full_name, ''\), NULLIF\(mu\.full_name, ''\), mu\.email\) AS actor_name/);
    expect(text).toMatch(/WHERE e\.check_id = @check_id/);
    expect(text).toMatch(/ORDER BY e\.at, e\.id/);
  });

  it('throws NOT_READY without touching the events table when the schema is absent', async () => {
    m.hasSchema.mockResolvedValue(false);
    const r = recorder();
    m.getReadPool.mockResolvedValue({ request: () => r.request });
    await expect(listPreopenEvents('c-1')).rejects.toMatchObject({ code: 'NOT_READY', status: 404 });
    expect(r.query).not.toHaveBeenCalled();
  });
});
