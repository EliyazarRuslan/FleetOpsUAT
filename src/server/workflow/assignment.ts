/**
 * Actor resolution and permission rules for workflow steps.
 *
 * A step may be assigned to a PERSON, a ROLE, or a GROUP. An instance may also
 * pin a specific `assignedUserId` (e.g. after a REASSIGN) which overrides the
 * step's declarative assignment. Delegation lets a stand-in act on a
 * principal's behalf. `super_admin` may always act.
 */
import type { Role } from '@/types/auth';
import {
  getActiveDelegateUserId,
  getPrincipalsForDelegate,
  listGroupMemberIds,
} from './repository';
import type { WorkflowInstance, WorkflowStep } from './types';

/**
 * The concrete set of user ids that may act on a step for a given instance.
 * Roles are NOT user ids, so role-based steps return an empty id set here —
 * use `canActOnInstance` for the full (role-aware) decision.
 */
export async function resolveStepActors(
  step: WorkflowStep,
  instance: WorkflowInstance,
): Promise<number[]> {
  // A pinned assignee overrides the step's declarative assignment.
  if (instance.assignedUserId != null) {
    return withDelegatesOf([instance.assignedUserId]);
  }

  if (step.assigneeType === 'PERSON' && step.assigneeRef) {
    const personId = Number(step.assigneeRef);
    if (Number.isFinite(personId)) return withDelegatesOf([personId]);
    return [];
  }

  if (step.assigneeType === 'GROUP' && step.assigneeRef) {
    const memberIds = await listGroupMemberIds(step.assigneeRef);
    return withDelegatesOf(memberIds);
  }

  // ROLE-based assignment cannot be expressed as user ids.
  return [];
}

/** Expand a set of principal ids to also include their active delegates. */
async function withDelegatesOf(principalIds: number[]): Promise<number[]> {
  const set = new Set<number>(principalIds);
  for (const principalId of principalIds) {
    const delegate = await getActiveDelegateUserId(principalId);
    if (delegate != null) set.add(delegate);
  }
  return [...set];
}

/**
 * Whether `userId` (holding `roles`) may act on `instance` at `step`.
 *
 * Rules (first match wins):
 *  1. super_admin → always.
 *  2. instance.assignedUserId set → that user, their active delegate, or super_admin.
 *  3. PERSON step → userId === ref, or userId is an active delegate of ref.
 *  4. ROLE step → roles include the ref.
 *  5. GROUP step → userId is a member, or an active delegate of a member.
 */
export async function canActOnInstance(
  instance: WorkflowInstance,
  step: WorkflowStep,
  userId: number,
  roles: Role[],
): Promise<boolean> {
  if (roles.includes('super_admin')) return true;

  if (instance.assignedUserId != null) {
    if (userId === instance.assignedUserId) return true;
    const delegate = await getActiveDelegateUserId(instance.assignedUserId);
    return delegate === userId;
  }

  if (step.assigneeType === 'PERSON' && step.assigneeRef) {
    const personId = Number(step.assigneeRef);
    if (userId === personId) return true;
    const delegate = await getActiveDelegateUserId(personId);
    return delegate === userId;
  }

  if (step.assigneeType === 'ROLE' && step.assigneeRef) {
    return roles.includes(step.assigneeRef as Role);
  }

  if (step.assigneeType === 'GROUP' && step.assigneeRef) {
    const memberIds = await listGroupMemberIds(step.assigneeRef);
    if (memberIds.includes(userId)) return true;
    // Acting on behalf of any member who delegated to this user.
    const principals = await getPrincipalsForDelegate(userId);
    return principals.some((p) => memberIds.includes(p));
  }

  return false;
}
