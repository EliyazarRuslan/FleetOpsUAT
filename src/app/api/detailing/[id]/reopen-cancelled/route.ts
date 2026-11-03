/**
 * POST /api/detailing/[id]/reopen-cancelled
 *
 * Bring a CANCELLED detailing job back to life on the Wait List. The planner's
 * right rail lists cancelled jobs in their own lane; this is the action behind
 * each row's Reopen button.
 *
 * NOT the same thing as /api/detailing/completed/[id]/approve-reopen — that one
 * approves a mobile reopen REQUEST on a completed job and runs through the
 * workflow engine (DETAILING_REOPEN). Cancelled jobs never enter that engine:
 * cancelling is a plain status PATCH, so undoing it is a direct action gated on
 * its own permission key rather than an approval.
 *
 * Lands the job at status PENDING / time_slot WAITLIST / job_date = today (SGT).
 * The date matters: the rail derives the Wait List aging badge from job_date, so
 * without it a reopened job would immediately read "7+d critical".
 */

import { NextRequest, NextResponse } from 'next/server';
import { laneRankMoveSet } from '@/server/detailing/laneOrder';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';
import { logActionAudit } from '@/server/audit';
import { recordJobMove } from '@/server/detailing/carryForward';
import { autoTagAfterSave } from '@/server/claims/earlyJobTagging';
import { recordJobAction, resolveActorName } from '@/server/detailing/jobActions';

/** Where a reopened job lands. The Wait List lane reads time_slot only, but
 *  PENDING matches what the expanded card's Reopen Job button writes. */
const REOPEN_STATUS = 'PENDING';
const REOPEN_SLOT = 'WAITLIST';

const bodySchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const user = await requireModuleAction(request, 'detailing', 'reopen-cancelled', {
      legacyRoles: ['super_admin', 'branch_manager', 'cce', 'customer_service'],
    });

    const { id } = await params;

    // Body is optional — the rail sends none today, but a reason typed in a
    // future prompt should reach the history line rather than be dropped.
    const parsed = bodySchema.safeParse((await request.json().catch(() => null)) ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' },
        { status: 400 },
      );
    }
    const reason = parsed.data.reason?.trim() || 'Cancelled job reopened to Wait List';

    const pool = await getPool();
    const existing = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`
        SELECT status, vehicle_number, time_slot,
               CONVERT(varchar(10), job_date, 23) AS job_date
        FROM fc_detailing_jobs WHERE id = @id
      `);
    const job = existing.recordset[0];
    if (!job) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }
    if (job.status !== 'CANCELLED') {
      return NextResponse.json(
        { success: false, error: 'Only cancelled jobs can be reopened from the Cancelled lane' },
        { status: 409 },
      );
    }

    const today = todaySg();

    // Tail of the Wait List for today, so a reopened job doesn't jump the queue.
    const orderResult = await pool.request()
      .input('d', sql.VarChar(10), today)
      .input('s', sql.VarChar(30), REOPEN_SLOT)
      .query('SELECT ISNULL(MAX(slot_order), 0) + 1 AS next_order FROM fc_detailing_jobs WHERE job_date = @d AND time_slot = @s');
    const nextOrder = orderResult.recordset[0]?.next_order || 1;

    // Re-check CANCELLED in the WHERE so two CCEs pressing Reopen at once
    // can't both claim the transition.
    // Lands at the bottom of the Wait List's unranked block.
    const rankSet = await laneRankMoveSet({ slot: '@slot', status: '@status' });
    const updated = await pool.request()
      .input('id', sql.VarChar(100), id)
      .input('status', sql.NVarChar(50), REOPEN_STATUS)
      .input('slot', sql.VarChar(30), REOPEN_SLOT)
      .input('d', sql.VarChar(10), today)
      .input('ord', sql.Int, nextOrder)
      .query(`
        UPDATE fc_detailing_jobs
        SET status = @status, time_slot = @slot, job_date = @d,
            slot_order = @ord${rankSet}, updated_at = GETDATE()
        WHERE id = @id AND status = 'CANCELLED'
      `);
    if (updated.rowsAffected[0] === 0) {
      return NextResponse.json(
        { success: false, error: 'Job is no longer cancelled — refresh and try again' },
        { status: 409 },
      );
    }

    const detail = `${job.time_slot ?? '—'} · ${job.job_date} → ${REOPEN_SLOT} · ${today}`;

    // Journey hop (recordJobMove swallows its own errors).
    await recordJobMove(pool, {
      jobId: id,
      fromDate: job.job_date,
      fromSlot: job.time_slot ?? null,
      toDate: today,
      toSlot: REOPEN_SLOT,
      reason: 'REOPENED',
      movedBy: user.email,
    });

    // History line — best-effort; a missing row must not undo the reopen.
    try {
      await recordJobAction({
        jobId: id,
        action: 'JOB_REOPENED',
        reason,
        detail,
        actorEmail: user.email,
        actorName: await resolveActorName(user.userId, user.email),
      });
    } catch (histErr) {
      console.error('[reopen-cancelled] history row failed:', histErr);
    }

    // Early Job $25: a cancel-untagged (AUTO) job in range gets its tag back;
    // a Traffic untag stays untagged (best-effort).
    await autoTagAfterSave(id, { userId: user.userId, email: user.email });

    logActionAudit(user, {
      action: 'UPDATE',
      module: 'detailing',
      recordTable: 'fc_detailing_jobs',
      recordId: id,
      fieldName: 'status',
      oldValue: 'CANCELLED',
      newValue: REOPEN_STATUS,
      summary: `Reopened cancelled job — ${detail}`,
    }).catch((e) => console.error('[reopen-cancelled] audit failed:', e));

    return NextResponse.json({
      success: true,
      data: {
        id,
        vehicleNumber: job.vehicle_number ?? null,
        status: REOPEN_STATUS,
        timeSlot: REOPEN_SLOT,
        jobDate: today,
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[reopen-cancelled] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to reopen job' }, { status: 500 });
  }
}
