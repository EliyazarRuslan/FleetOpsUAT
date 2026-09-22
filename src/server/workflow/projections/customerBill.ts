import { onBillApproved, onBillRejected, onBillSubmitted } from '@/server/customerBills';
import type { ProjectionContext, Projector } from './index';

const outcomes = {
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

/** Financial outcomes are terminal; submission shares the instance transaction. */
export const customerBillProjector: Projector = {
  async onStart(objectId, ctx) {
    await onBillSubmitted(Number(objectId), ctx.request);
  },
  async onComplete(status, objectId, ctx) {
    if (status === 'approved') await outcomes.onApprove(objectId, ctx);
    else if (status === 'rejected') await outcomes.onReject(objectId, ctx);
  },
};
