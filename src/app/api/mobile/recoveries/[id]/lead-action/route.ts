import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/server/db';
import { getPool, getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { logActionAudit } from '@/server/audit';
import { resolveLeadAccess } from '@/server/recoveries/srtWeekLead';
import { ensureHoldColumns } from '@/server/recoveries/breakdownHold';
import { recordRecoveryAction, type RecoveryActionKind } from '@/server/recoveries/recoveryJourney';

/**
 * POST /api/mobile/recoveries/[id]/lead-action
 *
 * Roster controls over an open breakdown job. Anyone on today's roster
 * (No. 1, 2, or 3), or the manual nominee, may call this; everyone else
 * gets 403.
 *
 *   PEND              — park the job with a reason (stays in the pool,
 *                       flagged PENDED).
 *   PEND_REPLACEMENT  — park the job waiting on a replacement vehicle.
 *   CANCEL            — cancel the job with a reason: case → CANCELLED,
 *                       active dispatches cancelled, the source planner job
 *                       (when open) → CANCELLED too.
 *
 * "Proceeding" (the lead taking the job themself) is the existing ./accept;
 * "Assign" is ./assign — both clear any standing hold below via this module's
 * table, so this endpoint only ever deals with holds and cancels.
 */

const actionSchema = z.object({
  action: z.enum(['PEND', 'PEND_REPLACEMENT', 'CANCEL']),
  reason: z.string().trim().max(500).optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const caller = await getMobileUserFromRequest(request);
    if (!caller) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    const { id } = await params;

    const body = await request.json().catch(() => null);
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }
    const { action, reason } = parsed.data;
    if ((action === 'PEND' || action === 'CANCEL') && !reason) {
      return NextResponse.json(
        { success: false, error: 'A reason is required for this action' },
        { status: 400 },
      );
    }

    const access = await resolveLeadAccess(caller);
    if (!access.canDispatch) {
      return NextResponse.json(
        {
          success: false,
          error: access.lead
            ? `Only today's rostered SRTs can do this (${access.lead.name} is No. 1)`
            : 'No No. 1 SRT is nominated this week — ask the CCE to set one',
        },
        { status: 403 },
      );
    }
    const existing = await db.breakdownCase.findUnique({
      where: { id },
      select: { id: true, status: true, sourceDetailingJobId: true, summary: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Case not found' }, { status: 404 });
    }
    if (existing.status === 'RESOLVED' || existing.status === 'CANCELLED') {
      return NextResponse.json(
        { success: false, error: `Case already ${existing.status.toLowerCase()}` },
        { status: 409 },
      );
    }

    await ensureHoldColumns();
    const pool = await getPool();

    if (action === 'CANCEL') {
      await pool
        .request()
        .input('id', sql.NVarChar(100), id)
        .input('reason', sql.NVarChar(500), reason ?? null)
        .query(`
          UPDATE breakdown_cases
          SET status = 'CANCELLED', recovery_status = 'CANCELLED',
              hold_status = NULL, hold_reason = @reason, updated_at = GETDATE()
          WHERE id = @id
        `);
      // Pull the job out of every SRT's queue.
      await db.mobileDispatch.updateMany({
        where: { caseType: 'BREAKDOWN', caseId: id, status: { notIn: ['CANCELLED', 'COMPLETED'] } },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
      // The planner's lane job follows the case — unless it already completed.
      if (existing.sourceDetailingJobId) {
        await pool
          .request()
          .input('jid', sql.NVarChar(100), existing.sourceDetailingJobId)
          .query(`
            UPDATE fc_detailing_jobs
            SET status = 'CANCELLED', updated_at = GETDATE()
            WHERE id = @jid AND (status IS NULL OR status NOT IN ('COMPLETED', 'CANCELLED'))
          `);
      }
    } else {
      await pool
        .request()
        .input('id', sql.NVarChar(100), id)
        .input('hold', sql.NVarChar(32), action === 'PEND' ? 'PENDED' : 'PEND_REPLACEMENT')
        .input('reason', sql.NVarChar(500), reason ?? null)
        .query(`
          UPDATE breakdown_cases
          SET hold_status = @hold, hold_reason = @reason, updated_at = GETDATE()
          WHERE id = @id
        `);
    }

    // Mirror onto the source planner job's Journey — best-effort.
    const journeyAction: RecoveryActionKind =
      action === 'CANCEL'
        ? 'RECOVERY_CANCELLED'
        : action === 'PEND'
          ? 'RECOVERY_PENDED'
          : 'RECOVERY_PEND_REPLACEMENT';
    const leadName = caller.fullName || caller.email;
    recordRecoveryAction(id, {
      action: journeyAction,
      reason:
        (action === 'CANCEL'
          ? 'Cancelled by No. 1 SRT'
          : action === 'PEND'
            ? 'Pended by No. 1 SRT'
            : 'Pending replacement — No. 1 SRT') + ` (${leadName})`,
      detail: reason ?? null,
      actorName: leadName,
      actorEmail: caller.email,
    }).catch((e) => console.error('[mobile/recoveries/lead-action] journey write failed:', e));

    // Audit under the lead's web identity when one exists.
    const readPool = await getReadPool();
    const webUser = await readPool
      .request()
      .input('email', sql.NVarChar(255), caller.email)
      .query<{ id: number; full_name: string | null }>(
        'SELECT TOP 1 id, full_name FROM users WHERE LOWER(email) = LOWER(@email)',
      );
    const actor = webUser.recordset[0];
    if (actor) {
      logActionAudit(
        { userId: actor.id, email: caller.email, fullName: actor.full_name ?? undefined },
        {
          action: 'UPDATE',
          module: 'recoveries',
          recordTable: 'BreakdownCase',
          recordId: id,
          summary: `No. 1 SRT ${action} on breakdown ${id}${reason ? `: ${reason}` : ''}`,
        },
      ).catch((e) => console.error('[mobile/recoveries/lead-action] audit failed:', e));
    }

    return NextResponse.json({ success: true, data: { action } });
  } catch (error) {
    console.error('[mobile/recoveries/lead-action]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to apply the action' },
      { status: 500 },
    );
  }
}
