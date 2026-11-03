import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/server/db';
import { getReadPool } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { logActionAudit } from '@/server/audit';
import { resolveLeadAccess } from '@/server/recoveries/srtWeekLead';
import { clearRecoveryPair, recordRecoveryAction } from '@/server/recoveries/recoveryJourney';
import {
  canClaimMobileRecovery,
  resolveMobileCallerWebUser,
} from '@/server/mobile/resolveCallerWebUser';

/**
 * POST /api/mobile/recoveries/[id]/release
 *
 * Put a held breakdown back in the open pool. Clears assigned_to and cancels
 * the active dispatch so any of today's No. 1 / No. 2 / No. 3 can Accept it.
 * The holder, or any rostered SRT, may release it. A reason is kept on the
 * job Journey.
 */

const bodySchema = z.object({
  reason: z.string().trim().min(1, 'A reason is required').max(500),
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
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 400 },
      );
    }

    const existing = await db.breakdownCase.findUnique({
      where: { id },
      select: { id: true, status: true, assignedTo: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Case not found' }, { status: 404 });
    }
    if (existing.status === 'RESOLVED' || existing.status === 'CANCELLED') {
      return NextResponse.json({ success: false, error: 'Case is already closed' }, { status: 409 });
    }

    const access = await resolveLeadAccess(caller);
    const pool = await getReadPool();
    const callerWeb = await resolveMobileCallerWebUser(pool, caller.email);
    if (!callerWeb || !canClaimMobileRecovery(callerWeb)) {
      return NextResponse.json(
        { success: false, error: 'Only SRT or recovery team users can return recovery jobs' },
        { status: 403 },
      );
    }
    const ownsViaCase = callerWeb != null && existing.assignedTo === callerWeb.id;
    const ownsViaDispatch = await db.mobileDispatch.findFirst({
      where: {
        caseType: 'BREAKDOWN',
        caseId: id,
        mobileUserId: caller.id,
        status: { notIn: ['CANCELLED', 'COMPLETED'] },
      },
      select: { id: true },
    });
    if (!access.canDispatch && !ownsViaCase && !ownsViaDispatch) {
      return NextResponse.json(
        { success: false, error: 'Only the SRT holding this job, or a rostered SRT, can return it to the pool' },
        { status: 403 },
      );
    }

    await db.breakdownCase.update({
      where: { id },
      data: { assignedTo: null },
    });
    await db.mobileDispatch.updateMany({
      where: {
        caseType: 'BREAKDOWN',
        caseId: id,
        status: { notIn: ['CANCELLED', 'COMPLETED'] },
      },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });

    const name = callerWeb?.full_name || caller.fullName || caller.email;
    const reason = parsed.data.reason;
    recordRecoveryAction(id, {
      action: 'RECOVERY_RETURNED',
      reason: `Returned to the open pool by ${name} — cannot perform`,
      detail: reason,
      actorName: name,
      actorEmail: caller.email,
    }).catch((e) => console.error('[mobile/recoveries/release] journey write failed:', e));
    clearRecoveryPair(id).catch((e) =>
      console.error('[mobile/recoveries/release] pair clear failed:', e),
    );

    if (callerWeb) {
      logActionAudit(
        {
          userId: callerWeb.id,
          email: callerWeb.email,
          fullName: callerWeb.full_name ?? undefined,
        },
        {
          action: 'UPDATE',
          module: 'recoveries',
          recordTable: 'BreakdownCase',
          recordId: id,
          summary: `Returned breakdown ${id} to the open pool — ${reason}`,
        },
      ).catch((e) => console.error('[mobile/recoveries/release] audit failed:', e));
    }

    return NextResponse.json({ success: true, data: { released: true } });
  } catch (error) {
    console.error('[mobile/recoveries/release]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to return the job to the pool' },
      { status: 500 },
    );
  }
}
