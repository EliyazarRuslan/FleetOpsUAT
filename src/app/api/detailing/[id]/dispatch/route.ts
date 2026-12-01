/**
 * POST /api/detailing/[id]/dispatch
 *
 * Dispatch a detailing job (fc_detailing_jobs row) to a mobile_user. Unlike
 * BreakdownCase (which has assigned_to integer FK), detailing jobs live in a
 * legacy table without a mobile_user FK — so we record the linkage in the
 * generic fc_mobile_dispatches table instead.
 *
 * /api/mobile/assignments unions BreakdownCase + this table when returning the
 * driver's queue, so a dispatched detailing job shows up next to breakdown
 * assignments in their app.
 */

import { NextRequest, NextResponse } from 'next/server';
import { queueJobAssignedAlert } from '@/server/notifications/jobAssigned';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { db } from '@/server/db';
import { getPool, getReadPool, sql } from '@/lib/db';
import { needsReplacementBeforeCcr, REPLACEMENT_REQUIRED_ERROR } from '@/lib/replacementGate';

const dispatchSchema = z.object({
  mobileUserId: z.string().min(1).max(100),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const dispatcher = await requireModuleAction(request, 'detailing', 'dispatch');

    const { id } = await params;

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 },
      );
    }

    const parsed = dispatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }

    // Confirm detailing job exists. Raw SQL because fc_detailing_jobs is not a Prisma model.
    const pool = await getReadPool();
    const check = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query(
        `SELECT id, status, replacement_decision, replacement_vehicle
         FROM fc_detailing_jobs WHERE id = @id`,
      );
    if (check.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Detailing job not found' },
        { status: 404 },
      );
    }
    const jobRow = check.recordset[0];
    const jobStatus = jobRow.status as string | null;
    if (jobStatus === 'COMPLETED') {
      return NextResponse.json(
        { success: false, error: 'Cannot dispatch a COMPLETED job' },
        { status: 400 },
      );
    }
    // Dispatching puts a field officer on the job — same gate as the CCR
    // assign control: a replacement-needed job waits for its plate first.
    if (needsReplacementBeforeCcr(jobRow.replacement_decision, jobRow.replacement_vehicle)) {
      return NextResponse.json(
        { success: false, error: REPLACEMENT_REQUIRED_ERROR },
        { status: 409 },
      );
    }

    const mobileUser = await db.mobileUser.findUnique({
      where: { id: parsed.data.mobileUserId },
      select: { id: true, email: true, fullName: true, active: true },
    });
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Mobile user not found' },
        { status: 404 },
      );
    }
    if (!mobileUser.active) {
      return NextResponse.json(
        { success: false, error: 'Mobile user is inactive' },
        { status: 400 },
      );
    }

    // Flip the detailing job to IN_PROGRESS so the planner row badge updates.
    // Only transition out of PENDING / WORKSHOP / NULL — never downgrade a
    // COMPLETED job (already blocked above) and never overwrite manual
    // operator statuses. WORKSHOP counts as re-dispatchable: the vehicle is
    // waiting at the workshop for its next visit.
    const writePool = await getPool();
    await writePool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        UPDATE fc_detailing_jobs
        SET status = 'IN_PROGRESS', updated_at = GETDATE()
        WHERE id = @id AND (status IS NULL OR status IN ('PENDING', 'WORKSHOP'))
      `);

    // Upsert dispatch — re-dispatching the same job to the same driver resets
    // status to DISPATCHED so it reappears in their queue.
    const dispatch = await db.mobileDispatch.upsert({
      where: {
        caseType_caseId_mobileUserId: {
          caseType: 'DETAILING',
          caseId: id,
          mobileUserId: mobileUser.id,
        },
      },
      update: {
        status: 'DISPATCHED',
        dispatchedAt: new Date(),
        cancelledAt: null,
        completedAt: null,
      },
      create: {
        caseType: 'DETAILING',
        caseId: id,
        mobileUserId: mobileUser.id,
        status: 'DISPATCHED',
        dispatchedBy: dispatcher.userId,
      },
    });
    queueJobAssignedAlert({ mobileUserId: mobileUser.id, caseType: 'DETAILING', caseId: id });

    return NextResponse.json({
      success: true,
      data: {
        id: dispatch.id,
        caseId: id,
        status: dispatch.status,
        assignedMobileUser: {
          id: mobileUser.id,
          email: mobileUser.email,
          fullName: mobileUser.fullName,
        },
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[detailing-dispatch] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to dispatch' },
      { status: 500 },
    );
  }
}
