import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { logActionAudit } from '@/server/audit';
import { clearHold } from '@/server/recoveries/breakdownHold';
import { recordRecoveryAction, stampRecoveryPair } from '@/server/recoveries/recoveryJourney';
import {
  canClaimMobileRecovery,
  resolveMobileCallerWebUser,
} from '@/server/mobile/resolveCallerWebUser';

/**
 * POST /api/mobile/recoveries/[id]/accept
 *
 * Shared-pool claim: the calling SRT takes an UNCLAIMED open recovery for
 * themselves — first accept wins. Unlike ./assign (explicit handover, may
 * reassign), accepting never steals: a case already owned by someone else
 * returns 409 TAKEN with the owner's name so the UI can show who has it.
 *
 * Ownership = the same two linkages the assign flow writes:
 *   breakdown_cases.assigned_to (web users.id) + fc_mobile_dispatches row.
 * Idempotent for the current owner re-tapping Accept.
 */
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

    const existing = await db.breakdownCase.findUnique({
      where: { id },
      select: { id: true, status: true, assignedTo: true, recoveryStatus: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Case not found' }, { status: 404 });
    }
    if (existing.status === 'RESOLVED') {
      return NextResponse.json({ success: false, error: 'Case already resolved' }, { status: 409 });
    }

    const pool = await getReadPool();
    const callerWebUser = await resolveMobileCallerWebUser(pool, caller.email);
    if (!callerWebUser) {
      return NextResponse.json(
        { success: false, error: 'Your account has no web identity — ask an admin to provision one' },
        { status: 409 },
      );
    }
    if (!canClaimMobileRecovery(callerWebUser)) {
      return NextResponse.json(
        { success: false, error: 'Only SRT or recovery team users can accept recovery jobs' },
        { status: 403 },
      );
    }

    // First-wins: someone else already owns it (an SRT on assigned_to, or
    // an active dispatch) → report who, never steal. A CCE/creator stamped
    // on assigned_to is not a claim — the job stays in the pool.
    if (existing.assignedTo != null && existing.assignedTo !== callerWebUser.id) {
      const owner = await pool
        .request()
        .input('uid', sql.Int, existing.assignedTo)
        .query<{ full_name: string | null; email: string; is_srt: number }>(`
          SELECT TOP 1 full_name, email,
            CASE WHEN role = 'srt' OR ',' + COALESCE(roles, '') + ',' LIKE '%,srt,%'
              THEN 1 ELSE 0 END AS is_srt
          FROM users WHERE id = @uid
        `);
      const ownerRow = owner.recordset[0];
      if (ownerRow?.is_srt) {
        const takenBy = ownerRow.full_name || ownerRow.email || 'another SRT';
        return NextResponse.json(
          { success: false, error: `Already taken by ${takenBy}`, code: 'TAKEN', takenBy },
          { status: 409 },
        );
      }
    }
    const otherDispatch = await db.mobileDispatch.findFirst({
      where: {
        caseType: 'BREAKDOWN',
        caseId: id,
        status: { notIn: ['CANCELLED', 'COMPLETED'] },
        mobileUserId: { not: caller.id },
      },
      select: { mobileUserId: true },
    });
    if (otherDispatch) {
      const owner = await db.mobileUser.findUnique({
        where: { id: otherDispatch.mobileUserId },
        select: { fullName: true, email: true },
      });
      const takenBy = owner?.fullName || owner?.email || 'another SRT';
      return NextResponse.json(
        { success: false, error: `Already taken by ${takenBy}`, code: 'TAKEN', takenBy },
        { status: 409 },
      );
    }

    // No replacement gate — recovery cases are accepted immediately; the
    // replacement is decided in parallel by the CCE (2026-08-18).

    await db.breakdownCase.update({
      where: { id },
      data: {
        assignedTo: callerWebUser.id,
        ...(existing.recoveryStatus == null ? { recoveryStatus: 'DISPATCHED' } : {}),
      },
    });

    await db.mobileDispatch.upsert({
      where: {
        caseType_caseId_mobileUserId: {
          caseType: 'BREAKDOWN',
          caseId: id,
          mobileUserId: caller.id,
        },
      },
      update: {
        status: 'DISPATCHED',
        dispatchedAt: new Date(),
        cancelledAt: null,
        completedAt: null,
        acknowledgedAt: null,
        dispatchedBy: callerWebUser.id,
      },
      create: {
        caseType: 'BREAKDOWN',
        caseId: id,
        mobileUserId: caller.id,
        status: 'DISPATCHED',
        dispatchedBy: callerWebUser.id,
      },
    });

    // Accepting supersedes any week-lead hold — best-effort.
    clearHold(id).catch((e) =>
      console.error('[mobile/recoveries/accept] clearing hold failed:', e),
    );

    // Mirror onto the source planner job (Journey line + SRT on the pair) —
    // best-effort, the accept already landed.
    const acceptorName = callerWebUser.full_name || caller.fullName || caller.email;
    recordRecoveryAction(id, {
      action: 'RECOVERY_ACCEPTED',
      reason: `Accepted from the pool by ${acceptorName}`,
      actorName: acceptorName,
      actorEmail: caller.email,
    }).catch((e) => console.error('[mobile/recoveries/accept] journey write failed:', e));
    stampRecoveryPair(id, { name: acceptorName, email: caller.email }).catch((e) =>
      console.error('[mobile/recoveries/accept] pair stamp failed:', e),
    );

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
        summary: `Accepted breakdown ${id} from the pool`,
      },
    ).catch((e) => console.error('[mobile/recoveries/accept] audit failed:', e));

    return NextResponse.json({ success: true, data: { accepted: true } });
  } catch (error) {
    console.error('[mobile/recoveries/accept]', error);
    return NextResponse.json({ success: false, error: 'Failed to accept case' }, { status: 500 });
  }
}
