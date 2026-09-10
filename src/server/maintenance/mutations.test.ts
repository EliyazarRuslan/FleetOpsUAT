import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mutationSchema, type MaintenanceMutation } from '@/lib/maintenance/validation';
import { emptyPlan } from './repository';
const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  begin: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
  pool: vi.fn(),
  state: vi.fn(),
}));
vi.mock('@/lib/db', () => {
  class Transaction {
    begin = mocks.begin;
    commit = mocks.commit;
    rollback = mocks.rollback;
  }
  class Request {
    input() {
      return this;
    }
    query = mocks.query;
  }
  const type = () => undefined;
  return {
    getPool: mocks.pool,
    sql: {
      Transaction,
      Request,
      ISOLATION_LEVEL: { SERIALIZABLE: 4 },
      NVarChar: type,
      VarChar: type,
      Int: type,
      Char: type,
      UniqueIdentifier: type,
      MAX: -1,
    },
  };
});
vi.mock('./repository', async () => {
  const actual = await vi.importActual<typeof import('./repository')>('./repository');
  return { ...actual, readState: mocks.state };
});
import { mutateMaintenance } from './mutations';
const plan = {
  ...emptyPlan('SERVICING'),
  revision: 1,
  intervalMonths: 6,
  intervalKm: 10000,
  lastDate: '2026-01-01',
  lastKm: 100,
  nextDate: '2026-07-01',
  nextKm: 10100,
};
const completion: MaintenanceMutation = {
  action: 'complete',
  requestId: '00000000-0000-4000-8000-000000000001',
  category: 'SERVICING',
  revision: 1,
  date: '2026-02-01',
  km: 200,
  outcome: 'SERVICE',
  notes: '',
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.pool.mockResolvedValue({});
  mocks.begin.mockResolvedValue(undefined);
  mocks.commit.mockResolvedValue(undefined);
  mocks.rollback.mockResolvedValue(undefined);
  mocks.state.mockResolvedValue({
    vehicles: [{ plans: [{ ...plan, assessment: {} }] }],
    readings: [],
    history: [],
  });
  mocks.query.mockImplementation(async (query: string) => {
    if (query.includes('sp_getapplock')) return { recordset: [{ result: 0 }] };
    if (query.includes('SELECT actor_id')) return { recordset: [] };
    if (query.includes('SELECT id FROM vehicles')) return { recordset: [{ id: 'vehicle' }] };
    if (query.includes('@@ROWCOUNT')) return { recordset: [{ changed: 1 }] };
    return { recordset: [] };
  });
});
const writes = () =>
  mocks.query.mock.calls
    .map((call) => String(call[0]))
    .filter((query) => /INSERT INTO|UPDATE fc_/.test(query));
describe('maintenance atomic mutations', () => {
  it('validates before opening a connection', async () => {
    await expect(mutateMaintenance('vehicle', 1, { ...completion, km: -1 })).rejects.toThrow();
    expect(mocks.pool).not.toHaveBeenCalled();
  });
  it('uses serializable transaction and vehicle lock; commits reading, history, plan, and request together', async () => {
    await mutateMaintenance('vehicle', 1, completion);
    expect(mocks.begin).toHaveBeenCalledWith(4);
    expect(
      mocks.query.mock.calls.filter((call) => String(call[0]).includes('sp_getapplock'))
    ).toHaveLength(2);
    expect(writes()).toHaveLength(4);
    expect(mocks.commit).toHaveBeenCalledOnce();
    expect(mocks.rollback).not.toHaveBeenCalled();
  });
  it('rejects a stale revision without writes', async () => {
    await expect(mutateMaintenance('vehicle', 1, { ...completion, revision: 0 })).rejects.toThrow(
      /changed/
    );
    expect(writes()).toHaveLength(0);
    expect(mocks.rollback).toHaveBeenCalledOnce();
  });
  it('rejects completion before previous service even when mileage increases', async () => {
    await expect(
      mutateMaintenance('vehicle', 1, { ...completion, date: '2025-12-31' })
    ).rejects.toThrow(/previous maintenance date/);
    expect(writes()).toHaveLength(0);
  });
  it('rejects completion with no interval', async () => {
    mocks.state.mockResolvedValue({
      vehicles: [{ plans: [{ ...emptyPlan('SERVICING'), revision: 1 }] }],
      readings: [],
      history: [],
    });
    await expect(mutateMaintenance('vehicle', 1, completion)).rejects.toThrow(/Configure/);
    expect(writes()).toHaveLength(0);
  });
  it('rolls back all writes if history insert fails', async () => {
    const implementation = mocks.query.getMockImplementation()!;
    mocks.query.mockImplementation(async (query: string) => {
      if (query.includes('INSERT INTO fc_maintenance_history')) throw new Error('write failed');
      return implementation(query);
    });
    await expect(mutateMaintenance('vehicle', 1, completion)).rejects.toThrow(/write failed/);
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(mocks.rollback).toHaveBeenCalledOnce();
  });
  it('returns success for exact retry without reading or advancing the plan', async () => {
    const hash = createHash('sha256')
      .update(
        JSON.stringify({
          requestId: completion.requestId,
          category: completion.category,
          revision: completion.revision,
          action: 'complete',
          date: completion.date,
          km: completion.km,
          outcome: completion.outcome,
          notes: completion.notes,
        })
      )
      .digest('hex');
    const implementation = mocks.query.getMockImplementation()!;
    mocks.query.mockImplementation(async (query: string) =>
      query.includes('SELECT actor_id')
        ? { recordset: [{ actorId: 1, vehicleId: 'vehicle', hash }] }
        : implementation(query)
    );
    await mutateMaintenance('vehicle', 1, completion);
    expect(writes()).toHaveLength(0);
    expect(mocks.state).not.toHaveBeenCalled();
    expect(mocks.commit).toHaveBeenCalledOnce();
  });
  it('rejects changed payload under reused request ID', async () => {
    const implementation = mocks.query.getMockImplementation()!;
    mocks.query.mockImplementation(async (query: string) =>
      query.includes('SELECT actor_id')
        ? { recordset: [{ actorId: 1, vehicleId: 'vehicle', hash: 'different' }] }
        : implementation(query)
    );
    await expect(mutateMaintenance('vehicle', 1, completion)).rejects.toThrow(
      /different operation/
    );
    expect(writes()).toHaveLength(0);
  });
});

afterEach(() => vi.useRealTimers());
it('accepts an exact schedule retry after its appointment date has passed', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-11T00:00:00Z'));
  const schedule: MaintenanceMutation = {
    action: 'schedule',
    requestId: completion.requestId,
    category: 'SERVICING',
    revision: 1,
    date: '2026-09-10',
    workshop: 'Test workshop',
  };
  const hash = createHash('sha256')
    .update(JSON.stringify(mutationSchema.parse(schedule)))
    .digest('hex');
  const implementation = mocks.query.getMockImplementation()!;
  mocks.query.mockImplementation(async (query: string) =>
    query.includes('SELECT actor_id')
      ? { recordset: [{ actorId: 1, vehicleId: 'vehicle', hash }] }
      : implementation(query)
  );
  await mutateMaintenance('vehicle', 1, schedule);
  expect(writes()).toHaveLength(0);
  expect(mocks.state).not.toHaveBeenCalled();
  expect(mocks.commit).toHaveBeenCalledOnce();
});
it('rejects a new appointment in the past before any mutation', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-11T00:00:00Z'));
  await expect(
    mutateMaintenance('vehicle', 1, {
      action: 'schedule',
      requestId: completion.requestId,
      category: 'SERVICING',
      revision: 1,
      date: '2026-09-10',
      workshop: 'Test workshop',
    })
  ).rejects.toThrow('Appointment cannot be in the past');
  expect(writes()).toHaveLength(0);
  expect(mocks.state).not.toHaveBeenCalled();
  expect(mocks.rollback).toHaveBeenCalledOnce();
});
