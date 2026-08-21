import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { logActionAudit } from '@/server/audit';
import { getWeekLead } from '@/server/recoveries/srtWeekLead';
import { clearHold } from '@/server/recoveries/breakdownHold';
import { recordRecoveryAction, stampRecoveryPair } from '@/server/recoveries/recoveryJourney';

/**
 * POST /api/mobile/recoveries/[id]/assign
 *
 * Field-side counterpart to /api/breakdowns/[id]/dispatch: an SRT hands a
 * recovery case to another SRT (or takes it themselves) without going through
 * the web Recoveries tracker.
 *
 * Two linkages have to move together or web and mobile disagree about who owns
 * the case:
 *   - breakdown_cases.assigned_to (int FK to users.id) — what the web tracker
 *     and /api/mobile/assignments' breakdown leg read.
 *   - fc_mobile_dispatches — the generic mobile queue. The previous assignee's
 *     row is CANCELLED so the job leaves their assignments list.
 *
 * recovery_status is only seeded to DISPATCHED when it is still NULL —
 * reassigning mid-recovery must not rewind ONSITE/RECOVERED.
 */

const assignSchema = z.object({
  mobileUserId: z.string().min(1).max(100),
  /** Present = a "cannot perform" hand-back: the holder returns the job (to
   *  the week lead) with the reason they could not do it. Logged as
   *  RECOVERY_RETURNED on the source job's Journey instead of a plain assign. */
  reason: z.string().trim().min(1).max(500).optional(),
});

interface WebUserRow {
  id: number;
  full_name: string | null;
  email: string;
}

/** Resolve a web users row from an email, case-insensitively. */
async function findWebUserByEmail(
  pool: sql.ConnectionPool,
  email: string,
): Promise<WebUserRow | undefined> {
  const result = await pool
    .request()
    .input('email', sql.NVarChar(255), email)
    .query<WebUserRow>(
      `SELECT TOP 1 id, full_name, email FROM users WHERE LOWER(email) = LOWER(@email)`,
    );
  return result.recordset[0];
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const caller = await getMobileUserFromRequest(request);
    if (!caller) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const { id } = await params;

    const body = await request.json().catch(() => null);
    const parsed = assignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }

    const existing = await db.breakdownCase.findUnique({
      where: { id },
      select: { id: true, status: true, assignedTo: true, recoveryStatus: true },
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Case not found' },
        { status: 404 },
      );
    }
    if (existing.status === 'RESOLVED') {
      return NextResponse.json(
        { success: false, error: 'Case already resolved' },
        { status: 409 },
      );
    }

    // No replacement gate — recovery cases hand to the SRT immediately; the
    // replacement is decided in parallel by the CCE (2026-08-18).

    // Who may assign: the week's "Nombor 1 SRT" (CCE-nominated lead) may
    // distribute or reassign ANY open case; everyone else may only hand over
    // a case they currently hold. Unclaimed pool jobs are taken via Accept.
    const weekLead = await getWeekLead();
    const callerIsLead = weekLead != null && weekLead.mobileUserId === caller.id;
    if (!callerIsLead) {
      const pool0 = await getReadPool();
      const callerWeb = await findWebUserByEmail(pool0, caller.email);
      const ownsViaCase =
        callerWeb != null && existing.assignedTo === callerWeb.id;
      const ownsViaDispatch = await db.mobileDispatch.findFirst({
        where: {
          caseType: 'BREAKDOWN',
          caseId: id,
          mobileUserId: caller.id,
          status: { notIn: ['CANCELLED', 'COMPLETED'] },
        },
        select: { id: true },
      });
      if (!ownsViaCase && !ownsViaDispatch) {
        return NextResponse.json(
          {
            success: false,
            error: weekLead
              ? `Only ${weekLead.name} (No. 1 SRT this week) can assign this job`
              : 'No No. 1 SRT is nominated this week — ask the CCE to set one, or Accept the job instead',
          },
          { status: 403 },
        );
      }
    }

    const assignee = await db.mobileUser.findUnique({
      where: { id: parsed.data.mobileUserId },
      select: { id: true, email: true, fullName: true, active: true },
    });
    if (!assignee || !assignee.active) {
      return NextResponse.json(
        { success: false, error: 'Assignee not found' },
        { status: 404 },
      );
    }

    const pool = await getReadPool();

    const assigneeWebUser = await findWebUserByEmail(pool, assignee.email);
    if (!assigneeWebUser) {
      return NextResponse.json(
        {
          success: false,
          error: 'Assignee has no web account — ask an admin to provision one',
        },
        { status: 409 },
      );
    }

    const callerWebUser = await findWebUserByEmail(pool, caller.email);
    const previousAssignedTo = existing.assignedTo;

    await db.breakdownCase.update({
      where: { id },
      data: {
        assignedTo: assigneeWebUser.id,
        ...(existing.recoveryStatus == null
          ? { recoveryStatus: 'DISPATCHED' }
          : {}),
      },
    });

    // Retire the outgoing SRT's queue entry. Best-effort: the assignment above
    // is the must-succeed core, but leaving this row DISPATCHED strands the job
    // in the old assignee's list.
    if (previousAssignedTo != null && previousAssignedTo !== assigneeWebUser.id) {
      try {
        const previous = await pool
          .request()
          .input('user_id', sql.Int, previousAssignedTo)
          .query<{ mobileUserId: string }>(`
            SELECT TOP 1 mu.id AS mobileUserId
            FROM users u
            INNER JOIN mobile_users mu ON LOWER(mu.email) = LOWER(u.email)
            WHERE u.id = @user_id
          `);
        const previousMobileUserId = previous.recordset[0]?.mobileUserId;
        if (previousMobileUserId) {
          await db.mobileDispatch.updateMany({
            where: {
              caseType: 'BREAKDOWN',
              caseId: id,
              mobileUserId: previousMobileUserId,
            },
            data: { status: 'CANCELLED', cancelledAt: new Date() },
          });
        }
      } catch (cancelErr) {
        console.error(
          '[mobile/recoveries/assign] cancelling prior dispatch failed:',
          cancelErr,
        );
      }
    }

    // Mirror into fc_mobile_dispatches so the mobile queue can union breakdown
    // + detailing through one source. Idempotent — reassigning resets status.
    await db.mobileDispatch.upsert({
      where: {
        caseType_caseId_mobileUserId: {
          caseType: 'BREAKDOWN',
          caseId: id,
          mobileUserId: assignee.id,
        },
      },
      update: {
        status: 'DISPATCHED',
        dispatchedAt: new Date(),
        cancelledAt: null,
        completedAt: null,
        acknowledgedAt: null,
        dispatchedBy: callerWebUser?.id ?? null,
      },
      create: {
        caseType: 'BREAKDOWN',
        caseId: id,
        mobileUserId: assignee.id,
        status: 'DISPATCHED',
        dispatchedBy: callerWebUser?.id ?? null,
      },
    });

    // Assigning supersedes any week-lead hold — best-effort.
    clearHold(id).catch((e) =>
      console.error('[mobile/recoveries/assign] clearing hold failed:', e),
    );

    const assignedToName =
      assigneeWebUser.full_name || assignee.fullName || assignee.email;

    // Mirror onto the source planner job (Journey line + SRT on the pair) —
    // best-effort, the assignment already landed.
    const assignerName = callerWebUser?.full_name || caller.fullName || caller.email;
    const returnReason = parsed.data.reason;
    recordRecoveryAction(id, {
      action: returnReason ? 'RECOVERY_RETURNED' : 'RECOVERY_ASSIGNED',
      reason: returnReason
        ? `Returned to ${assignedToName} by ${assignerName} — cannot perform`
        : `Assigned to ${assignedToName} by ${assignerName}`,
      detail: returnReason ?? null,
      actorName: assignerName,
      actorEmail: caller.email,
    }).catch((e) => console.error('[mobile/recoveries/assign] journey write failed:', e));
    stampRecoveryPair(id, { name: assignedToName, email: assignee.email }).catch((e) =>
      console.error('[mobile/recoveries/assign] pair stamp failed:', e),
    );

    if (callerWebUser) {
      logActionAudit(
        {
          userId: callerWebUser.id,
          email: callerWebUser.email,
          fullName: callerWebUser.full_name ?? undefined,
        },
        {
          action: 'UPDATE',
          module: 'recoveries',
          recordTable: 'BreakdownCase',
          recordId: id,
          summary: returnReason
            ? `Returned breakdown ${id} to ${assignedToName} — ${returnReason}`
            : `Assigned breakdown ${id} to ${assignedToName}`,
        },
      ).catch((e) =>
        console.error('[mobile/recoveries/assign] audit failed:', e),
      );
    }

    return NextResponse.json({ success: true, data: { assignedToName } });
  } catch (error) {
    console.error('[mobile/recoveries/assign]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to assign case' },
      { status: 500 },
    );
  }
}
