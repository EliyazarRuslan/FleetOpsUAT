import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { WorkflowInstance, WorkflowStep } from './types';

// ── transactional mock harness (RESEARCH.md Pattern 1) ──────────────────────
// engine.ts calls `new sql.Transaction(pool)` and `new sql.Request(tx)`
// directly, so `sql.Transaction`/`sql.Request` must be mocked as constructors
// (vi.fn().mockImplementation(...)), not just `getPool()` — see Pitfall 1.

const m = vi.hoisted(() => ({ getPool: vi.fn(async () => ({})) }));

function makeChain(recordset: unknown[] = []) {
  const chain = {
    input: vi.fn(() => chain),
    query: vi.fn(async () => ({ recordset, rowsAffected: [recordset.length] })),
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
    // NOTE: must be `function`, not an arrow function — engine.ts invokes these
    // as constructors (`new sql.Transaction(pool)` / `new sql.Request(tx)`),
    // and arrow functions have no [[Construct]] trap (throws "is not a
    // constructor" under this vitest/tinyspy version).
    Transaction: vi.fn().mockImplementation(function TransactionImpl() {
      return makeTx();
    }),
    Request: vi.fn().mockImplementation(function RequestImpl() {
      return makeChain();
    }),
  },
}));

const repo = vi.hoisted(() => ({
  getInstanceById: vi.fn(),
  getStep: vi.fn(),
  updateInstanceStatus: vi.fn(),
  updateInstanceStep: vi.fn(),
  updateInstanceAssignee: vi.fn(),
  insertAction: vi.fn(),
  getOpenInstanceForObject: vi.fn(),
  getActiveProcessByObject: vi.fn(),
  getProcessByKey: vi.fn(),
  listSteps: vi.fn(),
  insertInstance: vi.fn(),
}));
vi.mock('./repository', () => repo);

const assignmentMock = vi.hoisted(() => ({ canActOnInstance: vi.fn() }));
vi.mock('./assignment', () => assignmentMock);

const projectionsMock = vi.hoisted(() => ({ getProjection: vi.fn() }));
vi.mock('./projections', () => projectionsMock);

import { sql } from '@/lib/db';
import { approve, reject, cancel } from './engine';

const sqlMock = sql as unknown as {
  Transaction: ReturnType<typeof vi.fn>;
  Request: ReturnType<typeof vi.fn>;
};

function makeInstance(overrides: Partial<WorkflowInstance> = {}): WorkflowInstance {
  return {
    id: 1,
    processId: 1,
    objectType: 'CUSTOMER_BILL',
    objectId: '5',
    currentStepKey: 'APPROVAL',
    status: 'pending',
    assignedUserId: null,
    initiatedBy: 1,
    createdAt: null,
    completedAt: null,
    ...overrides,
  };
}

function makeStep(overrides: Partial<WorkflowStep> = {}): WorkflowStep {
  return {
    id: 1,
    processId: 1,
    stepKey: 'APPROVAL',
    name: 'Approval',
    sequence: 20,
    stepType: 'APPROVAL',
    requiresApproval: true,
    assigneeType: null,
    assigneeRef: null,
    onApproveStepKey: 'APPROVED',
    onRejectStepKey: 'REJECTED',
    terminalStatus: null,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

let fakeTx: ReturnType<typeof makeTx>;

beforeEach(() => {
  vi.resetAllMocks();
  fakeTx = makeTx();
  // Must be `function`, not an arrow function — see NOTE above.
  sqlMock.Transaction.mockImplementation(function TransactionImpl() {
    return fakeTx;
  });
  sqlMock.Request.mockImplementation(function RequestImpl() {
    return makeChain();
  });
  assignmentMock.canActOnInstance.mockResolvedValue(true);
  projectionsMock.getProjection.mockReturnValue({});
  repo.getInstanceById.mockResolvedValue(makeInstance());
  repo.getStep.mockResolvedValue(makeStep());
});

describe('decide (approve/reject)', () => {
  it('approve to a TERMINAL next step calls updateInstanceStatus and returns success:true', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance());
    repo.getStep
      .mockResolvedValueOnce(makeStep({ onApproveStepKey: 'APPROVED' }))
      .mockResolvedValueOnce(makeStep({ stepKey: 'APPROVED', stepType: 'TERMINAL', terminalStatus: 'approved' }));

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(true);
    expect(repo.updateInstanceStatus).toHaveBeenCalledWith(1, 'approved', expect.anything());
    expect(repo.updateInstanceStep).not.toHaveBeenCalled();
    expect(fakeTx.commit).toHaveBeenCalledTimes(1);
  });

  it('reject to a terminal step returns success:true and invokes the projector onReject', async () => {
    const onReject = vi.fn().mockResolvedValue(undefined);
    projectionsMock.getProjection.mockReturnValue({ onReject });
    repo.getInstanceById.mockResolvedValue(makeInstance());
    repo.getStep
      .mockResolvedValueOnce(makeStep({ onRejectStepKey: 'REJECTED' }))
      .mockResolvedValueOnce(makeStep({ stepKey: 'REJECTED', stepType: 'TERMINAL', terminalStatus: 'rejected' }));

    const result = await reject({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(true);
    expect(onReject).toHaveBeenCalledTimes(1);
    expect(fakeTx.commit).toHaveBeenCalledTimes(1);
  });

  it('approve to a non-terminal next step calls updateInstanceStep + updateInstanceAssignee, not updateInstanceStatus', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance());
    repo.getStep
      .mockResolvedValueOnce(makeStep({ onApproveStepKey: 'STEP2' }))
      .mockResolvedValueOnce(makeStep({ stepKey: 'STEP2', stepType: 'APPROVAL' }));

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(true);
    expect(repo.updateInstanceStep).toHaveBeenCalledWith(1, 'STEP2', expect.anything());
    expect(repo.updateInstanceAssignee).toHaveBeenCalled();
    expect(repo.updateInstanceStatus).not.toHaveBeenCalled();
    expect(fakeTx.commit).toHaveBeenCalledTimes(1);
  });

  it('an instance whose status !== pending returns the already-{status} error and rolls back without committing', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance({ status: 'approved' }));

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result).toEqual({ success: false, error: 'This item is already approved' });
    expect(fakeTx.rollback).toHaveBeenCalledTimes(1);
    expect(fakeTx.commit).not.toHaveBeenCalled();
  });

  it('getInstanceById null returns success:false Workflow instance not found', async () => {
    repo.getInstanceById.mockResolvedValue(null);

    const result = await approve({ instanceId: 999, userId: 1, roles: ['finance'] });

    expect(result).toEqual({ success: false, error: 'Workflow instance not found' });
    expect(fakeTx.rollback).toHaveBeenCalledTimes(1);
    expect(fakeTx.commit).not.toHaveBeenCalled();
  });

  it('getStep null returns success:false Current workflow step not found', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance());
    repo.getStep.mockResolvedValueOnce(null);

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result).toEqual({ success: false, error: 'Current workflow step not found' });
    expect(fakeTx.rollback).toHaveBeenCalledTimes(1);
    expect(fakeTx.commit).not.toHaveBeenCalled();
  });

  it('canActOnInstance false returns the ASSIGNED_ELSEWHERE error and rolls back', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance());
    repo.getStep.mockResolvedValue(makeStep());
    assignmentMock.canActOnInstance.mockResolvedValue(false);

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result).toEqual({
      success: false,
      error: 'This item is assigned to another approver',
    });
    expect(fakeTx.rollback).toHaveBeenCalledTimes(1);
    expect(fakeTx.commit).not.toHaveBeenCalled();
  });
});

describe('cancel', () => {
  it('happy cancel: updateInstanceStatus cancelled, insertAction CANCEL, commit, success:true', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance());
    repo.getStep.mockResolvedValue(makeStep());

    const result = await cancel({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(true);
    expect(repo.updateInstanceStatus).toHaveBeenCalledWith(1, 'cancelled', expect.anything());
    expect(repo.insertAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'CANCEL' }),
      expect.anything(),
    );
    expect(fakeTx.commit).toHaveBeenCalledTimes(1);
  });

  it('a non-pending cancel returns the already-{status} error', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance({ status: 'rejected' }));

    const result = await cancel({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result).toEqual({ success: false, error: 'This item is already rejected' });
    expect(fakeTx.rollback).toHaveBeenCalledTimes(1);
    expect(fakeTx.commit).not.toHaveBeenCalled();
  });
});
