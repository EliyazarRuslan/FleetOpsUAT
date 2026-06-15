/**
 * QUOTATION projector.
 *
 * Lifts the side-effects of the legacy approve/reject routes
 * (src/app/api/workshop/quotations/[qid]/approve|reject/route.ts) into the
 * workflow engine. On a terminal transition it:
 *   - APPROVED: sets quotations status/approved_by/approved_at, clears the
 *     rejection reason, and syncs the parent workshop job
 *     (quotation_status='APPROVED', quotation_amount = total).
 *   - REJECTED: sets quotations status/rejection_reason/rejected_by and syncs
 *     the parent workshop job (quotation_status='REJECTED').
 *
 * All mutations run inside the engine transaction via `ctx.request` so the
 * quotation, workshop job, and workflow state commit atomically.
 */
import { sql } from '@/lib/db';
import type { ProjectionContext, Projector } from './index';
import type { WorkflowStatus } from '../types';

/** A rejection reason is carried via the action comment; default when absent. */
async function applyApproved(objectId: string, ctx: ProjectionContext): Promise<void> {
  const quotationId = Number(objectId);
  if (!Number.isFinite(quotationId)) return;

  await ctx.request
    .input('qid', sql.Int, quotationId)
    .input('approvedBy', sql.Int, ctx.actorUserId)
    .query(`
      UPDATE quotations
      SET status = 'APPROVED', approved_by = @approvedBy, approved_at = SYSDATETIME(),
          rejection_reason = NULL, updated_at = SYSDATETIME()
      WHERE id = @qid AND status = 'PENDING';

      UPDATE wj
      SET wj.quotation_status = 'APPROVED', wj.quotation_amount = q.total_amount
      FROM workshop_jobs wj
      INNER JOIN quotations q ON q.workshop_job_id = wj.id
      WHERE q.id = @qid;
    `);
}

async function applyRejected(objectId: string, ctx: ProjectionContext): Promise<void> {
  const quotationId = Number(objectId);
  if (!Number.isFinite(quotationId)) return;

  await ctx.request
    .input('qid', sql.Int, quotationId)
    .input('rejectedBy', sql.Int, ctx.actorUserId)
    .input('reason', sql.NVarChar(500), ctx.reason ?? null)
    .query(`
      UPDATE quotations
      SET status = 'REJECTED', rejection_reason = @reason, rejected_by = @rejectedBy,
          updated_at = SYSDATETIME()
      WHERE id = @qid AND status = 'PENDING';

      UPDATE wj
      SET wj.quotation_status = 'REJECTED'
      FROM workshop_jobs wj
      INNER JOIN quotations q ON q.workshop_job_id = wj.id
      WHERE q.id = @qid;
    `);
}

export const quotationProjector: Projector = {
  async onComplete(
    status: WorkflowStatus,
    objectId: string,
    ctx: ProjectionContext,
  ): Promise<void> {
    if (status === 'approved') {
      await applyApproved(objectId, ctx);
    } else if (status === 'rejected') {
      await applyRejected(objectId, ctx);
    }
  },
};
