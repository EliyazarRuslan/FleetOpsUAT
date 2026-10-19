import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { WorkflowInstance } from './types';

// Same transactional mock harness as engine.test.ts: engine.ts constructs
// `new sql.Transaction(pool)` / `new sql.Request(tx)`, so both are mocked as
// `function` constructors (arrow functions cannot be `new`-ed).

const m = vi.hoisted(() => ({ getPool: vi.fn(async () => ({})) }));

function makeChain() {
  const chain = {
    input: vi.fn(() => chain),
    query: vi.fn(async () => ({ recordset: [], rowsAffected: [0] })),
  };
  return chain;
}

function makeTx() {
  return {
    begin: vi.fn(async () => {}),
    commit: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
  };
}

vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: {
    Int: 'Int',
    VarChar: () => 'VarChar',
    NVarChar: () => 'NVarChar',
    Bit: 'Bit',
    Transaction: vi.fn().mockImplementation(function TransactionImpl() {
      return makeTx();
    }),
    Request: vi.fn().mockImplementation(function RequestImpl() {
      return makeChain();
    }),
  },
}));

const repo = vi.hoisted(() => ({
  getOpenInstanceForObject: vi.fn(),
  updateInstanceStatus: vi.fn(),
  insertAction: vi.fn(),
}));
vi.mock('./repository', () => repo);

const assignmentMock = vi.hoisted(() => ({
  canActOnInstance: vi.fn(),
  resolveStepActors: vi.fn(),
}));
vi.mock('./assignment', () => assignmentMock);

const projectionsMock = vi.hoisted(() => ({ getProjection: vi.fn() }));
vi.mock('./projections', () => projectionsMock);

const notifyMock = vi.hoisted(() => ({ notifyWorkflow: vi.fn() }));
vi.mock('./notify', () => notifyMock);

import { sql } from '@/lib/db';
import { cancelForObject } from './engine';

const sqlMock = sql as unknown as {
  Transaction: ReturnType<typeof vi.fn>;
  Request: ReturnType<typeof vi.fn>;
};

function makeInstance(overrides: Partial<WorkflowInstance> = {}): WorkflowInstance {
  return {
    id: 7,
    processId: 1,
    objectType: 'CUSTOMER_BILL',
    objectId: '42',
    currentStepKey: 'APPROVAL',
    status: 'pending',
    assignedUserId: null,
    initiatedBy: 1,
    createdAt: null,
    completedAt: null,
    ...overrides,
  };
}

let fakeTx: ReturnType<typeof makeTx>;

beforeEach(() => {
  vi.resetAllMocks();
  m.getPool.mockResolvedValue({});
  fakeTx = makeTx();
  sqlMock.Transaction.mockImplementation(function TransactionImpl() {
    return fakeTx;
  });
  sqlMock.Request.mockImplementation(function RequestImpl() {
    return makeChain();
  });
});

describe('cancelForObject (system cancel)', () => {
  it('cancels the open instance and records a CANCEL with a NULL actor and truncated reason', async () => {
    repo.getOpenInstanceForObject.mockResolvedValue(makeInstance());
    const reason = 'x'.repeat(800);

    const result = await cancelForObject({
      objectType: 'CUSTOMER_BILL',
      objectId: '42',
      reason,
    });

    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ id: 7, status: 'cancelled', currentStepKey: null });
    // Loaded under a lock on a transaction-bound request.
    expect(repo.getOpenInstanceForObject).toHaveBeenCalledWith(
      'CUSTOMER_BILL',
      '42',
      expect.anything(),
      true,
    );
    expect(repo.updateInstanceStatus).toHaveBeenCalledWith(7, 'cancelled', expect.anything());
    expect(repo.insertAction).toHaveBeenCalledTimes(1);
    const [action] = repo.insertAction.mock.calls[0];
    expect(action).toEqual({
      instanceId: 7,
      fromStepKey: 'APPROVAL',
      toStepKey: null,
      action: 'CANCEL',
      actorUserId: null,
      comment: 'x'.repeat(500),
    });
    expect(fakeTx.commit).toHaveBeenCalledTimes(1);
    expect(fakeTx.rollback).not.toHaveBeenCalled();
    // No actor permission check, no projector, no notification.
    expect(assignmentMock.canActOnInstance).not.toHaveBeenCalled();
    expect(projectionsMock.getProjection).not.toHaveBeenCalled();
    expect(notifyMock.notifyWorkflow).not.toHaveBeenCalled();
  });

  it('returns ok(null) and writes nothing when no instance is open', async () => {
    repo.getOpenInstanceForObject.mockResolvedValue(null);

    const result = await cancelForObject({
      objectType: 'CUSTOMER_BILL',
      objectId: '42',
      reason: 'Vendor withdrew',
    });

    expect(result).toEqual({ success: true, data: null });
    expect(repo.updateInstanceStatus).not.toHaveBeenCalled();
    expect(repo.insertAction).not.toHaveBeenCalled();
    expect(fakeTx.commit).toHaveBeenCalledTimes(1);
  });

  it('rolls back and returns a fail result on a DB error', async () => {
    repo.getOpenInstanceForObject.mockResolvedValue(makeInstance());
    repo.insertAction.mockRejectedValue(new Error('db down'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await cancelForObject({
      objectType: 'CUSTOMER_BILL',
      objectId: '42',
      reason: 'Vendor amended',
    });

    expect(result).toEqual({ success: false, error: 'Could not cancel the approval' });
    expect(fakeTx.rollback).toHaveBeenCalledTimes(1);
    expect(fakeTx.commit).not.toHaveBeenCalled();
    expect(errSpy).toHaveBeenCalledWith('cancelForObject failed:', expect.any(Error));
    errSpy.mockRestore();
  });
});
