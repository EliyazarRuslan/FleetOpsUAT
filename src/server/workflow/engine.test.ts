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
  listOpenInstances: vi.fn(),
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
import { approve, reject, cancel, startInstance, reassign, listPendingForUser } from './engine';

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
  assignmentMock.resolveStepActors.mockResolvedValue([]);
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
    expect(repo.updateInstanceStep).toHaveBeenCalledWith(1, 'STEP2', expect.anything(), null);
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

describe('startInstance idempotency & race', () => {
  it('rolls back instance and start action when the domain submission projector fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    repo.getOpenInstanceForObject.mockResolvedValue(null);
    repo.getActiveProcessByObject.mockResolvedValue({ id: 1 });
    repo.listSteps.mockResolvedValue([makeStep()]);
    repo.insertInstance.mockResolvedValue(makeInstance());
    const onStart = vi.fn().mockRejectedValue(new Error('Bill no longer DRAFT'));
    projectionsMock.getProjection.mockReturnValue({ onStart });
    const result = await startInstance({ objectType: 'CUSTOMER_BILL', objectId: '5', initiatedBy: 7 });
    expect(result.success).toBe(false);
    expect(repo.insertAction).toHaveBeenCalled();
    expect(onStart).toHaveBeenCalled();
    expect(fakeTx.rollback).toHaveBeenCalledOnce();
    expect(fakeTx.commit).not.toHaveBeenCalled();
    expect(notifyMock.notifyWorkflow).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('an already-open instance short-circuits without opening a transaction', async () => {
    const existing = makeInstance({ id: 2 });
    repo.getOpenInstanceForObject.mockResolvedValue(existing);

    const result = await startInstance({
      objectType: 'CUSTOMER_BILL',
      objectId: '9',
      initiatedBy: 1,
    });

    expect(result).toEqual({ success: true, data: existing });
    expect(repo.insertInstance).not.toHaveBeenCalled();
  });

  it('recovers from a concurrent unique-violation race (2627) by re-reading the winning instance', async () => {
    repo.getOpenInstanceForObject
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(makeInstance({ id: 2 }));
    repo.getActiveProcessByObject.mockResolvedValue({
      id: 1,
      processKey: 'CUSTOMER_BILL_V1',
      name: 'Customer Bill',
      description: null,
      objectType: 'CUSTOMER_BILL',
      revision: 1,
      enabled: true,
      active: true,
      createdAt: null,
      updatedAt: null,
    });
    repo.listSteps.mockResolvedValue([makeStep({ stepType: 'START', sequence: 10 }), makeStep({ sequence: 20 })]);
    repo.insertInstance.mockRejectedValueOnce(Object.assign(new Error('dup'), { number: 2627 }));

    const result = await startInstance({
      objectType: 'CUSTOMER_BILL',
      objectId: '9',
      initiatedBy: 1,
    });

    expect(result.success).toBe(true);
    expect(result.data?.id).toBe(2);
  });

  it('treats error number 2601 as a unique violation too', async () => {
    repo.getOpenInstanceForObject
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(makeInstance({ id: 3 }));
    repo.getActiveProcessByObject.mockResolvedValue({
      id: 1,
      processKey: 'CUSTOMER_BILL_V1',
      name: 'Customer Bill',
      description: null,
      objectType: 'CUSTOMER_BILL',
      revision: 1,
      enabled: true,
      active: true,
      createdAt: null,
      updatedAt: null,
    });
    repo.listSteps.mockResolvedValue([makeStep({ stepType: 'START', sequence: 10 }), makeStep({ sequence: 20 })]);
    repo.insertInstance.mockRejectedValueOnce(Object.assign(new Error('dup'), { number: 2601 }));

    const result = await startInstance({
      objectType: 'CUSTOMER_BILL',
      objectId: '9',
      initiatedBy: 1,
    });

    expect(result.success).toBe(true);
    expect(result.data?.id).toBe(3);
  });

  it('a non-unique error with no open instance on re-read returns success:false', async () => {
    repo.getOpenInstanceForObject.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    repo.getActiveProcessByObject.mockResolvedValue({
      id: 1,
      processKey: 'CUSTOMER_BILL_V1',
      name: 'Customer Bill',
      description: null,
      objectType: 'CUSTOMER_BILL',
      revision: 1,
      enabled: true,
      active: true,
      createdAt: null,
      updatedAt: null,
    });
    repo.listSteps.mockResolvedValue([makeStep({ stepType: 'START', sequence: 10 }), makeStep({ sequence: 20 })]);
    repo.insertInstance.mockRejectedValueOnce(Object.assign(new Error('boom'), { number: 500 }));

    const result = await startInstance({
      objectType: 'CUSTOMER_BILL',
      objectId: '9',
      initiatedBy: 1,
    });

    expect(result).toEqual({ success: false, error: 'Failed to start workflow' });
  });
});

describe('atomicity (INTEG-05)', () => {
  it('rolls back both workflow instance state and domain mutation when the projector throws', async () => {
    repo.getInstanceById.mockResolvedValue(
      makeInstance({ id: 1, status: 'pending', objectType: 'CUSTOMER_BILL', objectId: '5' }),
    );
    repo.getStep
      .mockResolvedValueOnce(makeStep({ onApproveStepKey: 'APPROVED' }))
      .mockResolvedValueOnce(makeStep({ stepKey: 'APPROVED', stepType: 'TERMINAL', terminalStatus: 'approved' }));
    assignmentMock.canActOnInstance.mockResolvedValue(true);
    const onApprove = vi
      .fn()
      .mockRejectedValueOnce(new Error('bill not in SUBMITTED state'));
    projectionsMock.getProjection.mockReturnValue({ onApprove });

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(false);
    expect(fakeTx.commit).not.toHaveBeenCalled();
    expect(fakeTx.rollback).toHaveBeenCalledTimes(1);
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it('would fail if the transaction still committed after the projector threw (guards against a false-green regression)', async () => {
    // Sanity check on the harness itself: if commit *did* get called despite the
    // throw, this assertion (mirroring the one above) would fail — proving the
    // real test above is not vacuously true.
    repo.getInstanceById.mockResolvedValue(makeInstance({ id: 1, status: 'pending' }));
    repo.getStep
      .mockResolvedValueOnce(makeStep({ onApproveStepKey: 'APPROVED' }))
      .mockResolvedValueOnce(makeStep({ stepKey: 'APPROVED', stepType: 'TERMINAL', terminalStatus: 'approved' }));
    const onApprove = vi.fn().mockRejectedValueOnce(new Error('boom'));
    projectionsMock.getProjection.mockReturnValue({ onApprove });

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(false);
    expect(fakeTx.commit).not.toHaveBeenCalled();
  });
});

describe('SLA due_at threading (SLA-01)', () => {
  const activeProcess = {
    id: 1,
    processKey: 'CUSTOMER_BILL_V1',
    name: 'Customer Bill',
    description: null,
    objectType: 'CUSTOMER_BILL' as const,
    revision: 1,
    enabled: true,
    active: true,
    createdAt: null,
    updatedAt: null,
  };

  it('startInstance forwards the start step\'s slaMinutes to insertInstance', async () => {
    repo.getOpenInstanceForObject.mockResolvedValue(null);
    repo.getActiveProcessByObject.mockResolvedValue(activeProcess);
    repo.listSteps.mockResolvedValue([
      makeStep({ stepType: 'START', sequence: 10 }),
      makeStep({ sequence: 20, slaMinutes: 45 }),
    ]);
    repo.insertInstance.mockResolvedValue(makeInstance());

    const result = await startInstance({
      objectType: 'CUSTOMER_BILL',
      objectId: '9',
      initiatedBy: 1,
    });

    expect(result.success).toBe(true);
    expect(repo.insertInstance).toHaveBeenCalledWith(
      expect.objectContaining({ slaMinutes: 45 }),
      expect.anything(),
    );
  });

  it('startInstance forwards null when the start step has no slaMinutes', async () => {
    repo.getOpenInstanceForObject.mockResolvedValue(null);
    repo.getActiveProcessByObject.mockResolvedValue(activeProcess);
    repo.listSteps.mockResolvedValue([
      makeStep({ stepType: 'START', sequence: 10 }),
      makeStep({ sequence: 20, slaMinutes: null }),
    ]);
    repo.insertInstance.mockResolvedValue(makeInstance());

    const result = await startInstance({
      objectType: 'CUSTOMER_BILL',
      objectId: '9',
      initiatedBy: 1,
    });

    expect(result.success).toBe(true);
    expect(repo.insertInstance).toHaveBeenCalledWith(
      expect.objectContaining({ slaMinutes: null }),
      expect.anything(),
    );
  });

  it('decide() APPROVE to a non-terminal next step forwards nextStep.slaMinutes to updateInstanceStep', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance());
    repo.getStep
      .mockResolvedValueOnce(makeStep({ onApproveStepKey: 'STEP2' }))
      .mockResolvedValueOnce(makeStep({ stepKey: 'STEP2', stepType: 'APPROVAL', slaMinutes: 60 }));

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(true);
    expect(repo.updateInstanceStep).toHaveBeenCalledWith(1, 'STEP2', expect.anything(), 60);
  });

  it('decide() to a terminal step does not call updateInstanceStep (no due_at stamp on terminal transitions)', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance());
    repo.getStep
      .mockResolvedValueOnce(makeStep({ onApproveStepKey: 'APPROVED' }))
      .mockResolvedValueOnce(makeStep({ stepKey: 'APPROVED', stepType: 'TERMINAL', terminalStatus: 'approved' }));

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(true);
    expect(repo.updateInstanceStep).not.toHaveBeenCalled();
  });

  it('listPendingForUser returns dueAt and slaMinutes on each item', async () => {
    repo.listOpenInstances.mockResolvedValue([
      makeInstance({ id: 7, currentStepKey: 'APPROVAL', dueAt: '2026-07-13T00:00:00.000Z' }),
    ]);
    repo.getStep.mockResolvedValue(makeStep({ slaMinutes: 30 }));
    assignmentMock.canActOnInstance.mockResolvedValue(true);

    const items = await listPendingForUser(1, ['finance']);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      instanceId: 7,
      dueAt: '2026-07-13T00:00:00.000Z',
      slaMinutes: 30,
    });
  });
});

describe('post-commit notifications (NOTIF-01/02, T-02-05)', () => {
  const activeProcess = {
    id: 1,
    processKey: 'CUSTOMER_BILL_V1',
    name: 'Customer Bill',
    description: null,
    objectType: 'CUSTOMER_BILL' as const,
    revision: 1,
    enabled: true,
    active: true,
    createdAt: null,
    updatedAt: null,
  };

  it('startInstance emits workflow:pending exactly once after a successful commit', async () => {
    repo.getOpenInstanceForObject.mockResolvedValue(null);
    repo.getActiveProcessByObject.mockResolvedValue(activeProcess);
    repo.listSteps.mockResolvedValue([
      makeStep({ stepType: 'START', sequence: 10 }),
      makeStep({ sequence: 20 }),
    ]);
    const inserted = makeInstance({ id: 42, objectType: 'CUSTOMER_BILL', objectId: '9' });
    repo.insertInstance.mockResolvedValue(inserted);
    assignmentMock.resolveStepActors.mockResolvedValue([100, 200]);

    const result = await startInstance({
      objectType: 'CUSTOMER_BILL',
      objectId: '9',
      initiatedBy: 1,
    });

    expect(result.success).toBe(true);
    expect(notifyMock.notifyWorkflow).toHaveBeenCalledTimes(1);
    expect(notifyMock.notifyWorkflow).toHaveBeenCalledWith('workflow:pending', {
      instanceId: 42,
      objectType: 'CUSTOMER_BILL',
      targetUserIds: [100, 200],
    });
  });

  it('startInstance does NOT emit workflow:pending when the transaction rolls back', async () => {
    repo.getOpenInstanceForObject.mockResolvedValue(null);
    repo.getActiveProcessByObject.mockResolvedValue(activeProcess);
    repo.listSteps.mockResolvedValue([
      makeStep({ stepType: 'START', sequence: 10 }),
      makeStep({ sequence: 20 }),
    ]);
    repo.insertInstance.mockRejectedValueOnce(Object.assign(new Error('boom'), { number: 500 }));

    const result = await startInstance({
      objectType: 'CUSTOMER_BILL',
      objectId: '9',
      initiatedBy: 1,
    });

    expect(result.success).toBe(false);
    expect(notifyMock.notifyWorkflow).not.toHaveBeenCalled();
  });

  it('reassign emits workflow:reassigned exactly once after a successful commit', async () => {
    repo.getInstanceById.mockResolvedValue(
      makeInstance({ id: 5, objectType: 'CUSTOMER_BILL', currentStepKey: 'APPROVAL' }),
    );

    const result = await reassign({
      instanceId: 5,
      toUserId: 77,
      actorUserId: 1,
    });

    expect(result.success).toBe(true);
    expect(notifyMock.notifyWorkflow).toHaveBeenCalledTimes(1);
    expect(notifyMock.notifyWorkflow).toHaveBeenCalledWith('workflow:reassigned', {
      instanceId: 5,
      objectType: 'CUSTOMER_BILL',
      targetUserIds: [77],
      actorUserId: 1,
    });
  });

  it('reassign does NOT emit workflow:reassigned when the transaction rolls back', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance({ id: 5, status: 'pending' }));
    repo.insertAction.mockRejectedValueOnce(new Error('insert failed'));

    const result = await reassign({
      instanceId: 5,
      toUserId: 77,
      actorUserId: 1,
    });

    expect(result.success).toBe(false);
    expect(notifyMock.notifyWorkflow).not.toHaveBeenCalled();
  });

  it('reassign does NOT emit when the instance is already non-pending (no tx opened)', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance({ id: 5, status: 'approved' }));

    const result = await reassign({
      instanceId: 5,
      toUserId: 77,
      actorUserId: 1,
    });

    expect(result).toEqual({ success: false, error: 'This item is already approved' });
    expect(notifyMock.notifyWorkflow).not.toHaveBeenCalled();
  });
});

describe('post-commit failure isolation (CR-01)', () => {
  const activeProcess = {
    id: 1,
    processKey: 'CUSTOMER_BILL_V1',
    name: 'Customer Bill',
    description: null,
    objectType: 'CUSTOMER_BILL' as const,
    revision: 1,
    enabled: true,
    active: true,
    createdAt: null,
    updatedAt: null,
  };

  it('startInstance still returns success when post-commit resolveStepActors throws', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    repo.getOpenInstanceForObject.mockResolvedValue(null);
    repo.getActiveProcessByObject.mockResolvedValue(activeProcess);
    repo.listSteps.mockResolvedValue([
      makeStep({ stepType: 'START', sequence: 10 }),
      makeStep({ sequence: 20 }),
    ]);
    const inserted = makeInstance({ id: 42 });
    repo.insertInstance.mockResolvedValue(inserted);
    assignmentMock.resolveStepActors.mockRejectedValueOnce(new Error('db gone'));

    const result = await startInstance({
      objectType: 'CUSTOMER_BILL',
      objectId: '9',
      initiatedBy: 1,
    });

    expect(result).toEqual({ success: true, data: inserted });
    expect(notifyMock.notifyWorkflow).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('approve still returns success when the post-commit re-read throws (terminal transition committed)', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    repo.getInstanceById
      .mockResolvedValueOnce(makeInstance())
      .mockRejectedValueOnce(new Error('re-read boom'));
    repo.getStep
      .mockResolvedValueOnce(makeStep({ onApproveStepKey: 'APPROVED' }))
      .mockResolvedValueOnce(makeStep({ stepKey: 'APPROVED', stepType: 'TERMINAL', terminalStatus: 'approved' }));

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ id: 1, status: 'approved', currentStepKey: null });
    expect(fakeTx.commit).toHaveBeenCalledTimes(1);
    expect(fakeTx.rollback).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('approve advancing mid-chain still returns success when post-commit notify prep throws', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    repo.getInstanceById.mockResolvedValue(makeInstance());
    repo.getStep
      .mockResolvedValueOnce(makeStep({ onApproveStepKey: 'STEP2' }))
      .mockResolvedValueOnce(makeStep({ stepKey: 'STEP2', stepType: 'APPROVAL' }));
    assignmentMock.resolveStepActors.mockRejectedValueOnce(new Error('actors boom'));

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(true);
    expect(notifyMock.notifyWorkflow).not.toHaveBeenCalled();
    expect(fakeTx.commit).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it('cancel still returns success when the post-commit re-read throws', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    repo.getInstanceById
      .mockResolvedValueOnce(makeInstance())
      .mockRejectedValueOnce(new Error('re-read boom'));
    repo.getStep.mockResolvedValue(makeStep());

    const result = await cancel({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ status: 'cancelled', currentStepKey: null });
    expect(fakeTx.commit).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it('reassign still returns success when the post-commit re-read throws', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    repo.getInstanceById
      .mockResolvedValueOnce(makeInstance({ id: 5 }))
      .mockRejectedValueOnce(new Error('re-read boom'));

    const result = await reassign({ instanceId: 5, toUserId: 77, actorUserId: 1 });

    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ id: 5, assignedUserId: 77 });
    expect(notifyMock.notifyWorkflow).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });
});

describe('mid-chain approval notification (WR-05)', () => {
  it('approve to a non-terminal APPROVAL step emits workflow:pending to the new step actors', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance());
    repo.getStep
      .mockResolvedValueOnce(makeStep({ onApproveStepKey: 'STEP2' }))
      .mockResolvedValueOnce(makeStep({ stepKey: 'STEP2', stepType: 'APPROVAL' }));
    assignmentMock.resolveStepActors.mockResolvedValue([100, 200]);

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(true);
    expect(notifyMock.notifyWorkflow).toHaveBeenCalledTimes(1);
    expect(notifyMock.notifyWorkflow).toHaveBeenCalledWith('workflow:pending', {
      instanceId: 1,
      objectType: 'CUSTOMER_BILL',
      targetUserIds: [100, 200],
    });
  });

  it('approve to a TERMINAL step does not emit workflow:pending', async () => {
    repo.getInstanceById.mockResolvedValue(makeInstance());
    repo.getStep
      .mockResolvedValueOnce(makeStep({ onApproveStepKey: 'APPROVED' }))
      .mockResolvedValueOnce(makeStep({ stepKey: 'APPROVED', stepType: 'TERMINAL', terminalStatus: 'approved' }));

    const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

    expect(result.success).toBe(true);
    expect(notifyMock.notifyWorkflow).not.toHaveBeenCalled();
  });
});
