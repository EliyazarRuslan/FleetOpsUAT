/**
 * Object-type projections.
 *
 * The engine is object-agnostic: it only knows about processes, steps,
 * instances and actions. A *projector* is the bridge that mutates the actual
 * domain table (quotations, fc_detailing_jobs, users, …) in response to
 * workflow lifecycle events. Projectors are the ONLY place that touches domain
 * tables; the engine never does.
 *
 * Every hook runs inside the engine's transaction (when one is active) via the
 * `ctx.request` bound to it, so the domain mutation and the workflow state
 * change commit or roll back together.
 */
import { sql } from '@/lib/db';
import type { WorkflowObjectType, WorkflowStatus } from '../types';
import { quotationProjector } from './quotation';
import { detailingReopenProjector } from './detailingReopen';
import { userRegistrationProjector } from './userRegistration';
import { customerBillProjector } from './customerBill';

/** Context handed to every projector hook. */
export interface ProjectionContext {
  /** Request bound to the engine's active transaction. */
  request: sql.Request;
  /** Id of the user driving the transition. */
  actorUserId: number;
  /** Final status of the instance, when known (onComplete). */
  status?: WorkflowStatus;
  /** Free-text comment for the transition (e.g. a rejection reason). */
  reason?: string | null;
}

export interface Projector {
  onStart?: (objectId: string, ctx: ProjectionContext) => Promise<void>;
  onApprove?: (objectId: string, ctx: ProjectionContext) => Promise<void>;
  onReject?: (objectId: string, ctx: ProjectionContext) => Promise<void>;
  /** Called once when an instance reaches a terminal state. */
  onComplete?: (
    status: WorkflowStatus,
    objectId: string,
    ctx: ProjectionContext,
  ) => Promise<void>;
}

const PROJECTORS: Record<WorkflowObjectType, Projector> = {
  QUOTATION: quotationProjector,
  DETAILING_REOPEN: detailingReopenProjector,
  USER_REGISTRATION: userRegistrationProjector,
  CUSTOMER_BILL: customerBillProjector,
};

/** Resolve the projector for an object type (returns an empty projector if none). */
export function getProjection(objectType: WorkflowObjectType): Projector {
  return PROJECTORS[objectType] ?? {};
}
