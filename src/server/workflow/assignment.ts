/**
 * Actor resolution and permission rules for workflow steps.
 *
 * A step may be assigned to a PERSON, a ROLE, or a GROUP. An instance may also
 * pin a specific `assignedUserId` (e.g. after a REASSIGN) which overrides the
 * step's declarative assignment. Delegation lets a stand-in act on a
 * principal's behalf. `super_admin` may always act.
 *
 * Escalation override (D-02, SLA-02): once an instance is escalated
 * (`instance.escalatedAt != null`) and its step declares an escalation target
 * (`step.escalateToType` + `step.escalateToRef`), that target supersedes the
 * step's declarative assignee for both actor-resolution functions below.
 * PERSON escalation targets are instead realized entirely through the
 * `assignedUserId` pin (the escalation sweep pins it), so rule 2 governs that
 * case and the override branch below only matters for ROLE/GROUP escalation
 * (and is a no-op in the non-escalated case).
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

  // Escalation override — see module doc comment.
  const escalated =
    instance.escalatedAt != null && step.escalateToType != null && step.escalateToRef != null;
  const effType = escalated ? step.escalateToType : step.assigneeType;
  const effRef = escalated ? step.escalateToRef : step.assigneeRef;

  if (effType === 'PERSON' && effRef) {
    const personId = Number(effRef);
    if (Number.isFinite(personId)) return withDelegatesOf([personId]);
    return [];
  }

  if (effType === 'GROUP' && effRef) {
    const memberIds = await listGroupMemberIds(effRef);
    return withDelegatesOf(memberIds);
  }

  // ROLE-based assignment cannot be expressed as user ids.
  return [];
}

/** Expand a set of principal ids to also include their active delegates. */
async function withDelegatesOf(principalIds: number[]): Promise<number[]> {
  const set = new Set<number>(principalIds);
  const delegates = await Promise.all(principalIds.map((id) => getActiveDelegateUserId(id)));
  for (const delegate of delegates) {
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
 *  3. PERSON step (or PERSON escalation target) → userId === ref, or userId is an active delegate of ref.
 *  4. ROLE step (or ROLE escalation target) → roles include the ref.
 *  5. GROUP step (or GROUP escalation target) → userId is a member, or an active delegate of a member.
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

  // Escalation override — see module doc comment.
  const escalated =
    instance.escalatedAt != null && step.escalateToType != null && step.escalateToRef != null;
  const effType = escalated ? step.escalateToType : step.assigneeType;
  const effRef = escalated ? step.escalateToRef : step.assigneeRef;

  if (effType === 'PERSON' && effRef) {
    const personId = Number(effRef);
    if (userId === personId) return true;
    const delegate = await getActiveDelegateUserId(personId);
    return delegate === userId;
  }

  if (effType === 'ROLE' && effRef) {
    return roles.includes(effRef as Role);
  }

  if (effType === 'GROUP' && effRef) {
    const memberIds = new Set(await listGroupMemberIds(effRef));
    if (memberIds.has(userId)) return true;
    // Acting on behalf of any member who delegated to this user.
    const principals = await getPrincipalsForDelegate(userId);
    return principals.some((p) => memberIds.has(p));
  }

  return false;
}
