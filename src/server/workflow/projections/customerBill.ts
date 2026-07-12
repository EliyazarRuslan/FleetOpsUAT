/**
 * CUSTOMER_BILL projector.
 *
 * Bridges the generic workflow engine to the customer-bills domain. On a
 * terminal approval/rejection transition it flips the bill's status via the
 * domain helpers in `@/server/customerBills`:
 *   - APPROVE → onBillApproved(billId, approverUserId, ctx.request): SUBMITTED
 *     → APPROVED.
 *   - REJECT  → onBillRejected(billId, approverUserId, reason, ctx.request):
 *     SUBMITTED → REJECTED, stamping the rejection reason carried on the
 *     action comment.
 *
 * Like the quotation projector, the bill helpers run their SQL inside the
 * engine transaction via `ctx.request` — the domain mutation and the
 * workflow state change commit or roll back together (INTEG-01). They are
 * wired on `onApprove`/`onReject` (not `onComplete`) and are intentionally
 * idempotent + status-guarded so a re-run is a no-op. The actor id comes
 * from `ctx.actorUserId`; the reason from `ctx.reason` (the action comment),
 * defaulting to a generic string when blank.
 */
import { onBillApproved, onBillRejected } from '@/server/customerBills';
import type { ProjectionContext, Projector } from './index';

export const customerBillProjector: Projector = {
  async onApprove(objectId: string, ctx: ProjectionContext): Promise<void> {
    const billId = Number(objectId);
    if (!Number.isFinite(billId)) return;
    // Match the quotation projector: a projection failure propagates so the
    // engine rolls back. We log for diagnostics, then rethrow.
    try {
      await onBillApproved(billId, ctx.actorUserId ?? 0, ctx.request);
    } catch (error) {
      console.error('CUSTOMER_BILL projector onApprove failed', billId, error);
      throw error;
    }
  },

  async onReject(objectId: string, ctx: ProjectionContext): Promise<void> {
    const billId = Number(objectId);
    if (!Number.isFinite(billId)) return;
    // Match the quotation projector: a projection failure propagates so the
    // engine rolls back. We log for diagnostics, then rethrow.
    try {
      await onBillRejected(billId, ctx.actorUserId ?? 0, ctx.reason ?? 'Rejected', ctx.request);
    } catch (error) {
      console.error('CUSTOMER_BILL projector onReject failed', billId, error);
      throw error;
    }
  },
};
