import { describe, it, expect, vi, beforeEach } from 'vitest';

const repo = vi.hoisted(() => ({
  getActiveDelegateUserId: vi.fn(),
  getPrincipalsForDelegate: vi.fn(),
  listGroupMemberIds: vi.fn(),
}));
vi.mock('./repository', () => repo);

import { canActOnInstance } from './assignment';
import type { WorkflowInstance, WorkflowStep } from './types';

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

beforeEach(() => {
  vi.clearAllMocks();
  repo.getActiveDelegateUserId.mockResolvedValue(null);
  repo.getPrincipalsForDelegate.mockResolvedValue([]);
  repo.listGroupMemberIds.mockResolvedValue([]);
});

describe('canActOnInstance precedence', () => {
  it('rule 1: super_admin bypasses everything, even a pinned different assignee and a role the user lacks', async () => {
    const instance = makeInstance({ assignedUserId: 999 });
    const step = makeStep({ assigneeType: 'ROLE', assigneeRef: 'finance' });
    expect(await canActOnInstance(instance, step, 1, ['super_admin'])).toBe(true);
  });

  it('rule 1 negative: a non-super_admin role does not bypass', async () => {
    const instance = makeInstance({ assignedUserId: 999 });
    const step = makeStep({ assigneeType: 'ROLE', assigneeRef: 'finance' });
    expect(await canActOnInstance(instance, step, 1, ['finance'])).toBe(false);
  });

  it("rule 2: pinned assignedUserId wins over the step's own ROLE — a role holder who is not the pin is denied", async () => {
    const instance = makeInstance({ assignedUserId: 42 });
    const step = makeStep({ assigneeType: 'ROLE', assigneeRef: 'finance' });
    expect(await canActOnInstance(instance, step, 1, ['finance'])).toBe(false);
  });

  it('rule 2 positive: the pinned user may act with no roles at all', async () => {
    const instance = makeInstance({ assignedUserId: 42 });
    const step = makeStep({ assigneeType: 'ROLE', assigneeRef: 'finance' });
    expect(await canActOnInstance(instance, step, 42, [])).toBe(true);
  });

  it("rule 2b: the pinned assignee's active delegate may act (single-hop)", async () => {
    const instance = makeInstance({ assignedUserId: 42 });
    const step = makeStep({ assigneeType: 'ROLE', assigneeRef: 'finance' });
    repo.getActiveDelegateUserId.mockResolvedValueOnce(7);
    expect(await canActOnInstance(instance, step, 7, [])).toBe(true);
  });

  it('rule 3: PERSON step matches the referenced user id', async () => {
    const instance = makeInstance();
    const step = makeStep({ assigneeType: 'PERSON', assigneeRef: '5' });
    expect(await canActOnInstance(instance, step, 5, [])).toBe(true);
  });

  it('rule 3 negative: PERSON step denies a different user', async () => {
    const instance = makeInstance();
    const step = makeStep({ assigneeType: 'PERSON', assigneeRef: '5' });
    expect(await canActOnInstance(instance, step, 6, [])).toBe(false);
  });

  it("rule 3 delegate: the PERSON ref's active delegate may act (single-hop)", async () => {
    const instance = makeInstance();
    const step = makeStep({ assigneeType: 'PERSON', assigneeRef: '5' });
    repo.getActiveDelegateUserId.mockResolvedValueOnce(8);
    expect(await canActOnInstance(instance, step, 8, [])).toBe(true);
  });

  it('rule 4: ROLE step matches roles.includes(assigneeRef)', async () => {
    const instance = makeInstance();
    const step = makeStep({ assigneeType: 'ROLE', assigneeRef: 'finance' });
    expect(await canActOnInstance(instance, step, 1, ['finance'])).toBe(true);
  });

  it('rule 4 negative: ROLE step denies a user without the referenced role', async () => {
    const instance = makeInstance();
    const step = makeStep({ assigneeType: 'ROLE', assigneeRef: 'finance' });
    expect(await canActOnInstance(instance, step, 1, ['branch_manager'])).toBe(false);
  });

  it('rule 5: GROUP step matches a direct member id', async () => {
    const instance = makeInstance();
    const step = makeStep({ assigneeType: 'GROUP', assigneeRef: 'QUOTATION_APPROVERS' });
    repo.listGroupMemberIds.mockResolvedValueOnce([10, 11]);
    expect(await canActOnInstance(instance, step, 10, [])).toBe(true);
  });

  it('rule 5 delegate: a delegate acting on behalf of a group member may act (single-hop)', async () => {
    const instance = makeInstance();
    const step = makeStep({ assigneeType: 'GROUP', assigneeRef: 'QUOTATION_APPROVERS' });
    repo.listGroupMemberIds.mockResolvedValueOnce([10, 11]);
    repo.getPrincipalsForDelegate.mockResolvedValueOnce([10]);
    expect(await canActOnInstance(instance, step, 99, [])).toBe(true);
  });

  it('rule 5 negative: a non-member with no delegated principal is denied', async () => {
    const instance = makeInstance();
    const step = makeStep({ assigneeType: 'GROUP', assigneeRef: 'QUOTATION_APPROVERS' });
    repo.listGroupMemberIds.mockResolvedValueOnce([10, 11]);
    repo.getPrincipalsForDelegate.mockResolvedValueOnce([]);
    expect(await canActOnInstance(instance, step, 12, [])).toBe(false);
  });

  it('default: an unassigned step with no matching rule denies', async () => {
    const instance = makeInstance();
    const step = makeStep({ assigneeType: null, assigneeRef: null });
    expect(await canActOnInstance(instance, step, 1, [])).toBe(false);
  });
});
