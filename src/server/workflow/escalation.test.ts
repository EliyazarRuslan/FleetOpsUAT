import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { WorkflowInstance, WorkflowStep } from './types';

// ── transactional mock harness (mirrors engine.test.ts / 01-02-SUMMARY.md) ──
// escalation.ts calls `new sql.Transaction(pool)` and `new sql.Request(tx)`
// directly, so sql.Transaction/sql.Request must be mocked as constructors
// (named function expressions — arrow functions have no [[Construct]] trap).

const m = vi.hoisted(() => ({ getPool: vi.fn(async () => ({})) }));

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
    Transaction: vi.fn().mockImplementation(function TransactionImpl() {
      return makeTx();
    }),
    Request: vi.fn().mockImplementation(function RequestImpl() {
      return {};
    }),
  },
}));

const repo = vi.hoisted(() => ({
  listEscalationCandidates: vi.fn(),
  getInstanceById: vi.fn(),
  getStep: vi.fn(),
  updateInstanceAssignee: vi.fn(async () => {}),
  updateInstanceEscalatedAt: vi.fn(async () => {}),
  insertAction: vi.fn(async () => {}),
}));
vi.mock('./repository', () => repo);

const assignmentMock = vi.hoisted(() => ({ resolveStepActors: vi.fn() }));
vi.mock('./assignment', () => assignmentMock);

const notifyMock = vi.hoisted(() => ({ notifyWorkflow: vi.fn() }));
vi.mock('./notify', () => notifyMock);

import { sql } from '@/lib/db';
import { runEscalationSweep } from './escalation';

function makeInstance(overrides: Partial<WorkflowInstance> = {}): WorkflowInstance {
  return {
    id: 1,
    processId: 1,
    objectType: 'CUSTOMER_BILL',
    objectId: '1',
    currentStepKey: 'APPROVAL',
    status: 'pending',
    assignedUserId: null,
    initiatedBy: 1,
    createdAt: null,
    completedAt: null,
    dueAt: '2026-07-11T00:00:00.000Z',
    escalatedAt: null,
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
    assigneeType: 'ROLE',
    assigneeRef: 'finance',
    onApproveStepKey: 'APPROVED',
    onRejectStepKey: 'REJECTED',
    terminalStatus: null,
    createdAt: null,
    updatedAt: null,
    escalateToType: null,
    escalateToRef: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  assignmentMock.resolveStepActors.mockResolvedValue([]);
});

describe('runEscalationSweep', () => {
  it('(a) escalates a PERSON target: pins assignedUserId, stamps escalated_at, ESCALATE audit with null actor, commits once, notifies once', async () => {
    const instance = makeInstance();
    const step = makeStep({ escalateToType: 'PERSON', escalateToRef: '9' });
    repo.listEscalationCandidates.mockResolvedValueOnce([{ id: 1 }]);
    repo.getInstanceById.mockResolvedValue(instance);
    repo.getStep.mockResolvedValueOnce(step);

    const result = await runEscalationSweep();

    expect(result).toEqual({ escalated: 1, errors: [] });
    expect(repo.updateInstanceAssignee).toHaveBeenCalledWith(1, 9, expect.anything());
    expect(repo.updateInstanceEscalatedAt).toHaveBeenCalledWith(1, expect.anything());
    expect(repo.insertAction).toHaveBeenCalledWith(
      expect.objectContaining({
        instanceId: 1,
        action: 'ESCALATE',
        actorUserId: null,
      }),
      expect.anything(),
    );

    const txInstance = (sql.Transaction as unknown as ReturnType<typeof vi.fn>).mock.results[0]
      .value;
    expect(txInstance.commit).toHaveBeenCalledTimes(1);
    expect(txInstance.rollback).not.toHaveBeenCalled();
    expect(notifyMock.notifyWorkflow).toHaveBeenCalledTimes(1);
    expect(notifyMock.notifyWorkflow).toHaveBeenCalledWith(
      'workflow:escalated',
      expect.objectContaining({ instanceId: 1 }),
    );
  });

  it('(b) escalates a ROLE/GROUP target: clears assignedUserId (null) plus the same audit/notify', async () => {
    const instance = makeInstance();
    const step = makeStep({ escalateToType: 'ROLE', escalateToRef: 'branch_manager' });
    repo.listEscalationCandidates.mockResolvedValueOnce([{ id: 1 }]);
    repo.getInstanceById.mockResolvedValue(instance);
    repo.getStep.mockResolvedValueOnce(step);

    const result = await runEscalationSweep();

    expect(result).toEqual({ escalated: 1, errors: [] });
    expect(repo.updateInstanceAssignee).toHaveBeenCalledWith(1, null, expect.anything());
    expect(repo.updateInstanceEscalatedAt).toHaveBeenCalledWith(1, expect.anything());
    expect(repo.insertAction).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ESCALATE', actorUserId: null }),
      expect.anything(),
    );
    expect(notifyMock.notifyWorkflow).toHaveBeenCalledTimes(1);
  });

  it('(c) a step with no escalateToRef is skipped: no mutation, not counted in escalated', async () => {
    const instance = makeInstance();
    const step = makeStep({ escalateToType: null, escalateToRef: null });
    repo.listEscalationCandidates.mockResolvedValueOnce([{ id: 1 }]);
    repo.getInstanceById.mockResolvedValue(instance);
    repo.getStep.mockResolvedValueOnce(step);

    const result = await runEscalationSweep();

    expect(result).toEqual({ escalated: 0, errors: [] });
    expect(repo.updateInstanceAssignee).not.toHaveBeenCalled();
    expect(repo.updateInstanceEscalatedAt).not.toHaveBeenCalled();
    expect(repo.insertAction).not.toHaveBeenCalled();
    expect(notifyMock.notifyWorkflow).not.toHaveBeenCalled();

    const txInstance = (sql.Transaction as unknown as ReturnType<typeof vi.fn>).mock.results[0]
      .value;
    expect(txInstance.rollback).toHaveBeenCalledTimes(1);
    expect(txInstance.commit).not.toHaveBeenCalled();
  });

  it('(d) one candidate throwing does not abort the sweep for the rest', async () => {
    const goodInstance = makeInstance({ id: 2 });
    const goodStep = makeStep({ escalateToType: 'PERSON', escalateToRef: '9' });
    repo.listEscalationCandidates.mockResolvedValueOnce([{ id: 1 }, { id: 2 }]);
    repo.getInstanceById.mockImplementation(async (id: number) => {
      if (id === 1) throw new Error('boom');
      return goodInstance;
    });
    repo.getStep.mockResolvedValue(goodStep);

    const result = await runEscalationSweep();

    expect(result.escalated).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('instance 1');
    expect(result.errors[0]).toContain('boom');
  });

  it('(e) an empty candidate list escalates nothing (idempotency proxy for a second immediate sweep)', async () => {
    repo.listEscalationCandidates.mockResolvedValueOnce([]);

    const result = await runEscalationSweep();

    expect(result).toEqual({ escalated: 0, errors: [] });
    expect(repo.getInstanceById).not.toHaveBeenCalled();
  });

  // ── WR-01: overdue predicate re-verified under the UPDLOCK ────────────────
  const staleCases: Array<[string, Partial<WorkflowInstance>]> = [
    ['already escalated by an overlapping sweep (escalatedAt set)', { escalatedAt: '2026-07-11T01:00:00.000Z' }],
    ['no longer pending (approved between listing and locking)', { status: 'approved' }],
    ['advanced to a new step with a fresh, future due_at', { dueAt: '2099-01-01T00:00:00.000Z' }],
    ['due_at cleared (new step has no SLA)', { dueAt: null }],
  ];

  for (const [label, overrides] of staleCases) {
    it(`(f) WR-01: skips a candidate that is stale under the lock — ${label}`, async () => {
      const instance = makeInstance(overrides);
      const step = makeStep({ escalateToType: 'PERSON', escalateToRef: '9' });
      repo.listEscalationCandidates.mockResolvedValueOnce([{ id: 1 }]);
      repo.getInstanceById.mockResolvedValue(instance);
      repo.getStep.mockResolvedValue(step);

      const result = await runEscalationSweep();

      expect(result).toEqual({ escalated: 0, errors: [] });
      expect(repo.updateInstanceAssignee).not.toHaveBeenCalled();
      expect(repo.updateInstanceEscalatedAt).not.toHaveBeenCalled();
      expect(repo.insertAction).not.toHaveBeenCalled();
      expect(notifyMock.notifyWorkflow).not.toHaveBeenCalled();

      const txInstance = (sql.Transaction as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(txInstance.rollback).toHaveBeenCalledTimes(1);
      expect(txInstance.commit).not.toHaveBeenCalled();
    });
  }

  it('(g) WR-02: a PERSON target with a non-numeric ref is skipped and logged, not errored', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const instance = makeInstance();
    const step = makeStep({ escalateToType: 'PERSON', escalateToRef: 'jsmith' });
    repo.listEscalationCandidates.mockResolvedValueOnce([{ id: 1 }]);
    repo.getInstanceById.mockResolvedValue(instance);
    repo.getStep.mockResolvedValueOnce(step);

    const result = await runEscalationSweep();

    expect(result).toEqual({ escalated: 0, errors: [] });
    expect(repo.updateInstanceAssignee).not.toHaveBeenCalled();
    expect(repo.updateInstanceEscalatedAt).not.toHaveBeenCalled();
    expect(repo.insertAction).not.toHaveBeenCalled();
    expect(notifyMock.notifyWorkflow).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('non-numeric PERSON escalate_to_ref "jsmith"'),
    );

    const txInstance = (sql.Transaction as unknown as ReturnType<typeof vi.fn>).mock.results[0]
      .value;
    expect(txInstance.rollback).toHaveBeenCalledTimes(1);
    expect(txInstance.commit).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
