/**
 * Generic, object-agnostic workflow engine.
 *
 * The engine only manipulates processes/steps/instances/actions. Any change to
 * a real domain table is delegated to a *projector* (see ./projections), which
 * runs inside the same transaction as the workflow state change so they commit
 * atomically.
 *
 * Transitions take an UPDLOCK on the instance row inside an explicit
 * sql.Transaction to serialise concurrent approve/reject attempts.
 */
import { getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';
import { canActOnInstance, resolveStepActors } from './assignment';
import { notifyWorkflow } from './notify';
import { getProjection, type ProjectionContext } from './projections';
import * as repo from './repository';
import type {
  ApiResponse,
  PendingItem,
  WorkflowActionRecord,
  WorkflowInstance,
  WorkflowObjectType,
  WorkflowProcess,
  WorkflowStatus,
  WorkflowStep,
} from './types';

const ASSIGNED_ELSEWHERE = 'This item is assigned to another approver';

function fail<T>(error: string): ApiResponse<T> {
  return { success: false, error };
}
function ok<T>(data: T): ApiResponse<T> {
  return { success: true, data };
}

/** The active process for an object type. */
export async function getActiveProcess(
  objectType: WorkflowObjectType,
): Promise<WorkflowProcess | null> {
  return repo.getActiveProcessByObject(objectType);
}

/** The open instance for an object, or null. */
export async function getInstanceForObject(
  objectType: WorkflowObjectType,
  objectId: string,
): Promise<WorkflowInstance | null> {
  return repo.getOpenInstanceForObject(objectType, objectId);
}

/** Full action history for an instance (oldest first). */
export async function getHistory(instanceId: number): Promise<WorkflowActionRecord[]> {
  return repo.listActionsByInstance(instanceId);
}

/** Resolve the declarative assignee for a step (PERSON ref or null). */
function stepAssignee(step: WorkflowStep): number | null {
  if (step.assigneeType === 'PERSON' && step.assigneeRef) {
    const id = Number(step.assigneeRef);
    return Number.isFinite(id) ? id : null;
  }
  return null;
}

/** The first non-START step in sequence order, or null. */
function firstWorkStep(steps: WorkflowStep[]): WorkflowStep | null {
  const ordered = [...steps].sort((a, b) => a.sequence - b.sequence);
  return ordered.find((s) => s.stepType !== 'START') ?? null;
}

export interface StartInstanceInput {
  objectType: WorkflowObjectType;
  objectId: string;
  initiatedBy: number;
  /** Optional explicit process; falls back to the active process for the type. */
  processKey?: string;
}

/**
 * Start a workflow instance. Idempotent — if an open instance already exists
 * for (objectType, objectId) it is returned unchanged.
 */
export async function startInstance(
  input: StartInstanceInput,
): Promise<ApiResponse<WorkflowInstance>> {
  try {
    const existing = await repo.getOpenInstanceForObject(input.objectType, input.objectId);
    if (existing) return ok(existing);

    const process = input.processKey
      ? await repo.getProcessByKey(input.processKey)
      : await repo.getActiveProcessByObject(input.objectType);
    if (!process) return fail('No active workflow process for this object type');

    const steps = await repo.listSteps(process.id);
    const start = firstWorkStep(steps);
    if (!start) return fail('Workflow process has no actionable step');

    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    let instance: WorkflowInstance;
    try {
      instance = await repo.insertInstance(
        {
          processId: process.id,
          objectType: input.objectType,
          objectId: input.objectId,
          currentStepKey: start.stepKey,
          assignedUserId: stepAssignee(start),
          initiatedBy: input.initiatedBy,
          slaMinutes: start.slaMinutes ?? null,
        },
        new sql.Request(tx),
      );

      await repo.insertAction(
        {
          instanceId: instance.id,
          fromStepKey: null,
          toStepKey: start.stepKey,
          action: 'START',
          actorUserId: input.initiatedBy,
          comment: null,
        },
        new sql.Request(tx),
      );

      const projector = getProjection(input.objectType);
      if (projector.onStart) {
        const ctx: ProjectionContext = {
          request: new sql.Request(tx),
          actorUserId: input.initiatedBy,
        };
        await projector.onStart(input.objectId, ctx);
      }

      await tx.commit();
    } catch (error) {
      await tx.rollback().catch(() => {});
      throw error;
    }

    // Notify strictly after commit, outside the tx try/catch, so a change that
    // did not commit can never emit a notification (T-02-05). Post-commit
    // notify prep (actor resolution hits the DB) must never fail the
    // committed start — the instance is durable at this point (CR-01).
    try {
      const targetUserIds = await resolveStepActors(start, instance);
      notifyWorkflow('workflow:pending', {
        instanceId: instance.id,
        objectType: instance.objectType,
        targetUserIds,
      });
    } catch (notifyError) {
      console.error(
        'startInstance: post-commit notify prep failed (instance committed):',
        notifyError,
      );
    }
    return ok(instance);
  } catch (error) {
    // Concurrent start: a parallel call won the race and inserted the open
    // instance first, so our INSERT hit the filtered unique index
    // UX_wf_inst_open. Treat this as idempotent — re-read and return the
    // existing open instance instead of failing.
    if (isUniqueViolation(error)) {
      const existing = await repo.getOpenInstanceForObject(input.objectType, input.objectId);
      if (existing) return ok(existing);
    }
    console.error('startInstance failed:', error);
    return fail('Failed to start workflow');
  }
}

/** True if the error is a SQL Server unique-key / duplicate-key violation. */
function isUniqueViolation(error: unknown): boolean {
  const code = (error as { number?: number } | null)?.number;
  if (code === 2601 || code === 2627) return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return msg.includes('unique key') || msg.includes('duplicate');
}

type Decision = 'APPROVE' | 'REJECT';

interface DecideInput {
  instanceId: number;
  userId: number;
  roles: Role[];
  comment?: string | null;
}

/**
 * Shared approve/reject logic. Loads the instance + current step under an
 * UPDLOCK, enforces pending status + actor permission, computes the next step
 * from the graph, persists the transition, and invokes the projector — all in
 * one transaction.
 */
async function decide(
  decision: Decision,
  input: DecideInput,
): Promise<ApiResponse<WorkflowInstance>> {
  try {
    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const instance = await repo.getInstanceById(
        input.instanceId,
        new sql.Request(tx),
        true,
      );
      if (!instance) {
        await tx.rollback().catch(() => {});
        return fail('Workflow instance not found');
      }
      if (instance.status !== 'pending') {
        await tx.rollback().catch(() => {});
        return { success: false, error: `This item is already ${instance.status}` };
      }
      if (!instance.currentStepKey) {
        await tx.rollback().catch(() => {});
        return fail('Workflow instance has no current step');
      }

      const step = await repo.getStep(instance.processId, instance.currentStepKey);
      if (!step) {
        await tx.rollback().catch(() => {});
        return fail('Current workflow step not found');
      }

      const allowed = await canActOnInstance(instance, step, input.userId, input.roles);
      if (!allowed) {
        await tx.rollback().catch(() => {});
        return fail(ASSIGNED_ELSEWHERE);
      }

      const nextStepKey = decision === 'APPROVE' ? step.onApproveStepKey : step.onRejectStepKey;
      const nextStep = nextStepKey
        ? await repo.getStep(instance.processId, nextStepKey)
        : null;

      const fromStepKey = instance.currentStepKey;
      const stReq = new sql.Request(tx);
      const actReq = new sql.Request(tx);

      let terminalStatus: WorkflowStatus | null = null;
      if (!nextStep || nextStep.stepType === 'TERMINAL') {
        terminalStatus =
          (nextStep?.terminalStatus as WorkflowStatus | null) ??
          (decision === 'APPROVE' ? 'approved' : 'rejected');
      }

      if (terminalStatus) {
        await repo.updateInstanceStatus(instance.id, terminalStatus, stReq);
      } else {
        const reReq = new sql.Request(tx);
        await repo.updateInstanceStep(
          instance.id,
          nextStep!.stepKey,
          stReq,
          nextStep!.slaMinutes ?? null,
        );
        // Re-pin the declarative assignee of the next step (clearing any prior pin).
        await repo.updateInstanceAssignee(instance.id, stepAssignee(nextStep!), reReq);
      }

      await repo.insertAction(
        {
          instanceId: instance.id,
          fromStepKey,
          toStepKey: terminalStatus ? null : nextStep!.stepKey,
          action: decision,
          actorUserId: input.userId,
          comment: input.comment ?? null,
        },
        actReq,
      );

      const projector = getProjection(instance.objectType);
      const ctx: ProjectionContext = {
        request: new sql.Request(tx),
        actorUserId: input.userId,
        status: terminalStatus ?? undefined,
        reason: input.comment ?? null,
      };
      if (decision === 'APPROVE' && projector.onApprove) {
        await projector.onApprove(instance.objectId, ctx);
      }
      if (decision === 'REJECT' && projector.onReject) {
        await projector.onReject(instance.objectId, {
          request: new sql.Request(tx),
          actorUserId: input.userId,
          reason: input.comment ?? null,
        });
      }
      if (terminalStatus && projector.onComplete) {
        await projector.onComplete(terminalStatus, instance.objectId, {
          request: new sql.Request(tx),
          actorUserId: input.userId,
          status: terminalStatus,
          reason: input.comment ?? null,
        });
      }

      await tx.commit();

      // ── Post-commit: must never fail the committed transition (CR-01) ──
      // The transition is durable from here; any error below is logged and
      // the caller still receives success with the best data available.
      let updated: WorkflowInstance | null = null;
      try {
        updated = await repo.getInstanceById(instance.id);
      } catch (postCommitError) {
        console.error(
          `${decision.toLowerCase()}: post-commit re-read failed (transition committed):`,
          postCommitError,
        );
      }
      const committed: WorkflowInstance =
        updated ??
        (terminalStatus
          ? { ...instance, status: terminalStatus, currentStepKey: null }
          : {
              ...instance,
              currentStepKey: nextStep!.stepKey,
              assignedUserId: stepAssignee(nextStep!),
            });

      // A mid-chain transition that lands on another actionable step must
      // notify the new step's assignees, mirroring startInstance (WR-05).
      if (!terminalStatus) {
        try {
          const targetUserIds = await resolveStepActors(nextStep!, committed);
          notifyWorkflow('workflow:pending', {
            instanceId: instance.id,
            objectType: instance.objectType,
            targetUserIds,
          });
        } catch (notifyError) {
          console.error(
            `${decision.toLowerCase()}: post-commit notify prep failed (transition committed):`,
            notifyError,
          );
        }
      }
      return ok(committed);
    } catch (error) {
      await tx.rollback().catch(() => {});
      throw error;
    }
  } catch (error) {
    console.error(`${decision.toLowerCase()} failed:`, error);
    return fail(`Failed to ${decision.toLowerCase()} item`);
  }
}

export function approve(input: DecideInput): Promise<ApiResponse<WorkflowInstance>> {
  return decide('APPROVE', input);
}

export function reject(input: DecideInput): Promise<ApiResponse<WorkflowInstance>> {
  return decide('REJECT', input);
}

/** Cancel an open instance (no projector side-effect on the domain table). */
export async function cancel(input: DecideInput): Promise<ApiResponse<WorkflowInstance>> {
  try {
    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const instance = await repo.getInstanceById(input.instanceId, new sql.Request(tx), true);
      if (!instance) {
        await tx.rollback().catch(() => {});
        return fail('Workflow instance not found');
      }
      if (instance.status !== 'pending') {
        await tx.rollback().catch(() => {});
        return { success: false, error: `This item is already ${instance.status}` };
      }
      if (!instance.currentStepKey) {
        await tx.rollback().catch(() => {});
        return fail('Workflow instance has no current step');
      }

      const step = await repo.getStep(instance.processId, instance.currentStepKey);
      const allowed =
        step && (await canActOnInstance(instance, step, input.userId, input.roles));
      if (!allowed) {
        await tx.rollback().catch(() => {});
        return fail(ASSIGNED_ELSEWHERE);
      }

      const fromStepKey = instance.currentStepKey;
      await repo.updateInstanceStatus(instance.id, 'cancelled', new sql.Request(tx));
      await repo.insertAction(
        {
          instanceId: instance.id,
          fromStepKey,
          toStepKey: null,
          action: 'CANCEL',
          actorUserId: input.userId,
          comment: input.comment ?? null,
        },
        new sql.Request(tx),
      );

      await tx.commit();

      // Post-commit re-read must never fail the committed cancellation (CR-01).
      let updated: WorkflowInstance | null = null;
      try {
        updated = await repo.getInstanceById(instance.id);
      } catch (postCommitError) {
        console.error(
          'cancel: post-commit re-read failed (cancellation committed):',
          postCommitError,
        );
      }
      return ok(updated ?? { ...instance, status: 'cancelled', currentStepKey: null });
    } catch (error) {
      await tx.rollback().catch(() => {});
      throw error;
    }
  } catch (error) {
    console.error('cancel failed:', error);
    return fail('Failed to cancel item');
  }
}

/** Max stored length of a system-cancel reason (column is NVARCHAR(1000)). */
const SYSTEM_CANCEL_REASON_MAX = 500;

/**
 * System cancel of the open instance on an object (vendor withdraw/amend,
 * spec 2026-10-19 §6.2). No actor permission check — callers are trusted
 * server code that has already authorised the requester. Records a CANCEL
 * action with a NULL actor and the reason. Returns ok(null) when nothing is
 * open (already decided or never started); the caller re-reads the object to
 * tell those apart.
 *
 * Like cancel(), this runs no projector and emits no notification.
 */
export async function cancelForObject(input: {
  objectType: WorkflowObjectType;
  objectId: string;
  reason: string;
}): Promise<ApiResponse<WorkflowInstance | null>> {
  let tx: sql.Transaction | null = null;
  try {
    const pool = await getPool();
    tx = new sql.Transaction(pool);
    await tx.begin();
    const instance = await repo.getOpenInstanceForObject(
      input.objectType,
      input.objectId,
      new sql.Request(tx),
      true,
    );
    if (!instance) {
      await tx.commit();
      return ok(null);
    }

    await repo.updateInstanceStatus(instance.id, 'cancelled', new sql.Request(tx));
    await repo.insertAction(
      {
        instanceId: instance.id,
        fromStepKey: instance.currentStepKey,
        toStepKey: null,
        action: 'CANCEL',
        actorUserId: null,
        comment: input.reason.slice(0, SYSTEM_CANCEL_REASON_MAX),
      },
      new sql.Request(tx),
    );
    await tx.commit();
    return ok({ ...instance, status: 'cancelled', currentStepKey: null });
  } catch (error) {
    await tx?.rollback().catch(() => {});
    console.error('cancelForObject failed:', error);
    return fail('Could not cancel the approval');
  }
}

export interface ReassignInput {
  instanceId: number;
  toUserId: number;
  actorUserId: number;
  comment?: string | null;
}

/**
 * Pin an instance to a specific user. Authorization (super_admin) is enforced
 * at the route layer; this records the transition and updates the assignee.
 */
export async function reassign(
  input: ReassignInput,
): Promise<ApiResponse<WorkflowInstance>> {
  try {
    const instance = await repo.getInstanceById(input.instanceId);
    if (!instance) return fail('Workflow instance not found');
    if (instance.status !== 'pending') {
      return { success: false, error: `This item is already ${instance.status}` };
    }

    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await repo.updateInstanceAssignee(input.instanceId, input.toUserId, new sql.Request(tx));
      await repo.insertAction(
        {
          instanceId: input.instanceId,
          fromStepKey: instance.currentStepKey,
          toStepKey: instance.currentStepKey,
          action: 'REASSIGN',
          actorUserId: input.actorUserId,
          comment: input.comment ?? null,
        },
        new sql.Request(tx),
      );
      await tx.commit();
    } catch (error) {
      await tx.rollback().catch(() => {});
      throw error;
    }

    // Notify strictly after commit, outside the tx try/catch (T-02-05).
    notifyWorkflow('workflow:reassigned', {
      instanceId: input.instanceId,
      objectType: instance.objectType,
      targetUserIds: [input.toUserId],
      actorUserId: input.actorUserId,
    });

    // Post-commit re-read must never fail the committed reassignment (CR-01).
    let updated: WorkflowInstance | null = null;
    try {
      updated = await repo.getInstanceById(input.instanceId);
    } catch (postCommitError) {
      console.error(
        'reassign: post-commit re-read failed (reassignment committed):',
        postCommitError,
      );
    }
    return ok(updated ?? { ...instance, assignedUserId: input.toUserId });
  } catch (error) {
    console.error('reassign failed:', error);
    return fail('Failed to reassign item');
  }
}

export interface SetDelegateInput {
  userId: number;
  delegateUserId: number;
  fromDate?: string | null;
  toDate?: string | null;
}

export async function setDelegate(
  input: SetDelegateInput,
): Promise<ApiResponse<{ delegateUserId: number }>> {
  try {
    if (input.userId === input.delegateUserId) {
      return fail('A user cannot delegate to themselves');
    }
    const delegate = await repo.setDelegate({
      userId: input.userId,
      delegateUserId: input.delegateUserId,
      fromDate: input.fromDate ?? null,
      toDate: input.toDate ?? null,
    });
    return ok({ delegateUserId: delegate.delegateUserId });
  } catch (error) {
    console.error('setDelegate failed:', error);
    return fail('Failed to set delegate');
  }
}

export async function clearDelegate(userId: number): Promise<ApiResponse<{ cleared: boolean }>> {
  try {
    const cleared = await repo.clearDelegate(userId);
    return ok({ cleared });
  } catch (error) {
    console.error('clearDelegate failed:', error);
    return fail('Failed to clear delegate');
  }
}

/**
 * Every open instance the given user may act on right now, resolved across
 * PERSON / ROLE / GROUP assignment plus active delegation.
 */
export async function listPendingForUser(
  userId: number,
  roles: Role[],
): Promise<PendingItem[]> {
  const open = await repo.listOpenInstances();
  const items: PendingItem[] = [];

  // Cache steps per process to avoid repeated lookups.
  const stepCache = new Map<string, WorkflowStep | null>();
  const getStepCached = async (processId: number, stepKey: string) => {
    const cacheKey = `${processId}:${stepKey}`;
    if (!stepCache.has(cacheKey)) {
      stepCache.set(cacheKey, await repo.getStep(processId, stepKey));
    }
    return stepCache.get(cacheKey) ?? null;
  };

  for (const inst of open) {
    if (!inst.currentStepKey) continue;
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- sequential on purpose: the step cache fills as the loop walks instances; parallel awaits would race the cache into duplicate repo.getStep round trips
    const step = await getStepCached(inst.processId, inst.currentStepKey);
    if (!step) continue;
    const allowed = await canActOnInstance(inst, step, userId, roles);
    if (!allowed) continue;
    items.push({
      instanceId: inst.id,
      processId: inst.processId,
      objectType: inst.objectType,
      objectId: inst.objectId,
      currentStepKey: inst.currentStepKey,
      status: inst.status,
      assignedUserId: inst.assignedUserId,
      initiatedBy: inst.initiatedBy,
      initiatorName: inst.initiatorName,
      createdAt: inst.createdAt,
      dueAt: inst.dueAt ?? null,
      slaMinutes: step.slaMinutes ?? null,
    });
  }
  return items;
}
