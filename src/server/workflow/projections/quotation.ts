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
 * Vendor portal (spec 2026-10-19 §4/§6.3), only once hasVendorPortalSchema()
 * is true — an un-migrated DB runs exactly the legacy batches above:
 *   - APPROVED: vendor quotes (vendor_id set) also get authorised_at, and their
 *     job moves CHECK_IN/PENDING/ADDITIONAL_QUOTE → ONGOING and its
 *     quotation_amount becomes the SUM of its APPROVED vendor quotations
 *     (original + supplementaries). Staff-entered (non-vendor) quotes keep
 *     the legacy "latest approved total" amount.
 *   - REJECTED SUPPLEMENTARY: the job keeps quotation_status (the original is
 *     still approved) and a vendor job in ADDITIONAL_QUOTE goes back to ONGOING.
 *
 * All mutations run inside the engine transaction via `ctx.request` so the
 * quotation, workshop job, and workflow state commit atomically. Order inside
 * each batch: the PENDING-guarded quotation UPDATE first, workshop_jobs last
 * (global lock order: instance → quotation → workshop_jobs, see
 * src/server/vendorPortal/lifecycle.lock.ts).
 */
import { sql } from '@/lib/db';
import { hasVendorPortalSchema } from '@/server/vendorPortal/schema';
import type { ProjectionContext, Projector } from './index';
import type { WorkflowStatus } from '../types';

const LEGACY_APPROVE_SQL = `
      UPDATE quotations
      SET status = 'APPROVED', approved_by = @approvedBy, approved_at = SYSDATETIME(),
          rejection_reason = NULL, updated_at = SYSDATETIME()
      WHERE id = @qid AND status = 'PENDING';

      UPDATE wj
      SET wj.quotation_status = 'APPROVED', wj.quotation_amount = q.total_amount
      FROM workshop_jobs wj
      INNER JOIN quotations q ON q.workshop_job_id = wj.id
      WHERE q.id = @qid;
    `;

const VENDOR_APPROVE_SQL = `
      UPDATE quotations
      SET status = 'APPROVED', approved_by = @approvedBy, approved_at = SYSDATETIME(),
          rejection_reason = NULL, updated_at = SYSDATETIME(),
          authorised_at = CASE WHEN vendor_id IS NOT NULL THEN SYSDATETIME() ELSE authorised_at END
      WHERE id = @qid AND status = 'PENDING';

      UPDATE wj
      SET wj.quotation_status = 'APPROVED',
          wj.quotation_amount = CASE
            WHEN q.vendor_id IS NULL THEN q.total_amount
            ELSE COALESCE(
              (SELECT SUM(a.total_amount) FROM quotations a
               WHERE a.workshop_job_id = wj.id AND a.status = 'APPROVED' AND a.vendor_id IS NOT NULL),
              q.total_amount) END,
          wj.status = CASE
            WHEN q.vendor_id IS NOT NULL AND wj.status IN ('CHECK_IN', 'PENDING', 'ADDITIONAL_QUOTE')
            THEN 'ONGOING' ELSE wj.status END
      FROM workshop_jobs wj
      INNER JOIN quotations q ON q.workshop_job_id = wj.id
      WHERE q.id = @qid AND q.status = 'APPROVED';
    `;

const LEGACY_REJECT_SQL = `
      UPDATE quotations
      SET status = 'REJECTED', rejection_reason = @reason, rejected_by = @rejectedBy,
          updated_at = SYSDATETIME()
      WHERE id = @qid AND status = 'PENDING';

      UPDATE wj
      SET wj.quotation_status = 'REJECTED'
      FROM workshop_jobs wj
      INNER JOIN quotations q ON q.workshop_job_id = wj.id
      WHERE q.id = @qid;
    `;

const VENDOR_REJECT_SQL = `
      UPDATE quotations
      SET status = 'REJECTED', rejection_reason = @reason, rejected_by = @rejectedBy,
          updated_at = SYSDATETIME()
      WHERE id = @qid AND status = 'PENDING';

      UPDATE wj
      SET wj.quotation_status = CASE
            WHEN q.kind = 'SUPPLEMENTARY' THEN wj.quotation_status ELSE 'REJECTED' END,
          wj.status = CASE
            WHEN q.kind = 'SUPPLEMENTARY' AND q.vendor_id IS NOT NULL AND wj.status = 'ADDITIONAL_QUOTE'
            THEN 'ONGOING' ELSE wj.status END
      FROM workshop_jobs wj
      INNER JOIN quotations q ON q.workshop_job_id = wj.id
      WHERE q.id = @qid AND q.status = 'REJECTED';
    `;

/**
 * Schema probe on the engine's transaction-bound request. The probe declares
 * no parameters and reads only catalog metadata (no row locks), so reusing the
 * same request for the projector batch afterwards keeps one connection, one
 * transaction and the instance → quotation → job lock order.
 */
function vendorSchema(ctx: ProjectionContext): Promise<boolean> {
  return hasVendorPortalSchema({ request: () => ctx.request });
}

async function applyApproved(objectId: string, ctx: ProjectionContext): Promise<void> {
  const quotationId = Number(objectId);
  if (!Number.isFinite(quotationId)) return;

  const batch = (await vendorSchema(ctx)) ? VENDOR_APPROVE_SQL : LEGACY_APPROVE_SQL;
  await ctx.request
    .input('qid', sql.Int, quotationId)
    .input('approvedBy', sql.Int, ctx.actorUserId)
    .query(batch);
}

async function applyRejected(objectId: string, ctx: ProjectionContext): Promise<void> {
  const quotationId = Number(objectId);
  if (!Number.isFinite(quotationId)) return;

  const batch = (await vendorSchema(ctx)) ? VENDOR_REJECT_SQL : LEGACY_REJECT_SQL;
  await ctx.request
    .input('qid', sql.Int, quotationId)
    .input('rejectedBy', sql.Int, ctx.actorUserId)
    .input('reason', sql.NVarChar(500), ctx.reason ?? null)
    .query(batch);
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
