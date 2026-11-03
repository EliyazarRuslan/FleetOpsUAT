import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { db } from '@/server/db';
import { getQuotationById, canDecideQuotation } from '@/server/workshopQuotations';
import { canDecideQuotationByPolicy } from '../../access';
import { rolesOf } from '@/types/auth';
import * as engine from '@/server/workflow';
import { logActionAudit } from '@/server/audit';
import { afterQuotationDecided } from '@/server/vendorPortal/notify';
import { routeStuckVendorQuote } from '@/server/vendorPortal/reconcile';

const VENDOR_ROUTING_MESSAGE = 'This vendor quote is still being routed for approval — try again in a minute';
import { z } from 'zod';

/** Map a workflow-engine error message to the HTTP status the clients expect. */
function engineErrorStatus(error: string | undefined): number {
  const message = error ?? '';
  if (message.includes('assigned to another approver')) return 403;
  if (message.includes('already') || message.includes('not pending')) return 409;
  return 400;
}

const rejectSchema = z.object({
  reason: z.string().min(1).max(500),
});

/** POST /api/workshop/quotations/[qid]/reject — reject a pending quotation. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ qid: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { qid } = await params;
    const quotationId = parseInt(qid, 10);
    if (isNaN(quotationId)) {
      return NextResponse.json({ success: false, error: 'Invalid quotation ID' }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = rejectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const existing = await getQuotationById(quotationId);
    if (!existing) return NextResponse.json({ success: false, error: 'Quotation not found' }, { status: 404 });

    // Route through the workflow engine when an instance exists for this quotation.
    // The QUOTATION projector writes quotations + workshop_jobs inside the engine
    // transaction, so we must NOT also run the inline UPDATE here on success.
    const instance = await engine.getInstanceForObject('QUOTATION', qid);
    if (instance) {
      const decided = await engine.reject({
        instanceId: instance.id,
        userId: user.userId,
        roles: rolesOf(user),
        comment: parsed.data.reason,
      });
      if (!decided.success) {
        return NextResponse.json(
          { success: false, error: decided.error ?? 'Failed to reject quotation' },
          { status: engineErrorStatus(decided.error) },
        );
      }
      logActionAudit(user, {
        action: 'UPDATE', module: 'workshop', recordTable: 'quotations', recordId: qid,
        fieldName: 'status', oldValue: existing.status, newValue: 'REJECTED',
        summary: `Rejected quotation ${existing.quotationRef} for ${existing.vehicleRegno ?? 'vehicle'} — ${parsed.data.reason}`,
      }).catch((e) => console.error('[workshop quotation reject POST] audit failed:', e));
      afterQuotationDecided(quotationId, 'REJECTED', parsed.data.reason)
        .catch((e) => console.error('[workshop quotation reject POST] vendor notify failed:', e));
      const data = await getQuotationById(quotationId);
      return NextResponse.json({ success: true, data });
    }

    // A vendor-portal quote must go through the engine: never decide it inline.
    if (existing.status.toUpperCase() === 'PENDING' && (await routeStuckVendorQuote(quotationId))) {
      return NextResponse.json({ success: false, error: VENDOR_ROUTING_MESSAGE }, { status: 409 });
    }

    // Legacy fallback (no engine instance — quotation created before the engine):
    // keep the original inline reject logic unchanged.
    // Assigned approver / approver-pool rule; legacy role check when no pool configured.
    const roles = rolesOf(user);
    const decision = await canDecideQuotation(user.userId, roles, existing.assignedApprover);
    const allowed = decision === 'LEGACY' ? await canDecideQuotationByPolicy(request) : decision;
    if (!allowed) {
      return NextResponse.json(
        { success: false, error: 'This quotation is assigned to another approver' },
        { status: 403 },
      );
    }

    if (existing.status !== 'PENDING') {
      return NextResponse.json(
        { success: false, error: `Quotation is already ${existing.status.toLowerCase()}` },
        { status: 409 },
      );
    }

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, quotationId)
      .input('reason', sql.NVarChar(500), parsed.data.reason)
      .input('rejectedBy', sql.Int, user.userId)
      .query(`
        UPDATE quotations
        SET status = 'REJECTED', rejection_reason = @reason, rejected_by = @rejectedBy, updated_at = SYSDATETIME()
        WHERE id = @id AND status = 'PENDING'
      `);
    if (result.rowsAffected[0] === 0) {
      return NextResponse.json({ success: false, error: 'Quotation is no longer pending' }, { status: 409 });
    }

    // Sync the parent workshop job's quotation status. Job status itself is untouched.
    // NOTE: the quotation row is already REJECTED at this point — if this sync fails we
    // return 500 with partial state, and a retry will 409, so the job must be re-synced
    // manually. Acceptable tradeoff for now.
    if (existing.workshopJobId) {
      await db.workshopJob.update({
        where: { id: existing.workshopJobId },
        data: { quotationStatus: 'REJECTED' },
      });
    }

    logActionAudit(user, {
      action: 'UPDATE', module: 'workshop', recordTable: 'quotations', recordId: qid,
      fieldName: 'status', oldValue: existing.status, newValue: 'REJECTED',
      summary: `Rejected quotation ${existing.quotationRef} for ${existing.vehicleRegno ?? 'vehicle'} — ${parsed.data.reason}`,
    }).catch((e) => console.error('[workshop quotation reject POST] audit failed:', e));
    afterQuotationDecided(quotationId, 'REJECTED', parsed.data.reason)
      .catch((e) => console.error('[workshop quotation reject POST] vendor notify failed:', e));

    const data = await getQuotationById(quotationId);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('Failed to reject quotation:', error);
    return NextResponse.json({ success: false, error: 'Failed to reject quotation' }, { status: 500 });
  }
}
