import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/server/db';
import { getReadPool } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { logActionAudit } from '@/server/audit';
import {
  canClaimMobileRecovery,
  resolveMobileCallerWebUser,
} from '@/server/mobile/resolveCallerWebUser';
import { autoClaimRecovery } from '@/server/recoveries/autoClaimRecovery';
import { recordRecoveryAction } from '@/server/recoveries/recoveryJourney';

const bodySchema = z.object({
  recoveryStatus: z.enum(['ONSITE', 'RECOVERED']),
});

/** Forward-only lifecycle the field presses walk: DISPATCHED → ONSITE →
 *  RECOVERED. null counts as DISPATCHED (accept seeds it, legacy cases may
 *  predate that). */
const ALLOWED: Record<string, string[]> = {
  ONSITE: ['DISPATCHED'],
  RECOVERED: ['DISPATCHED', 'ONSITE'],
};

/**
 * POST /api/mobile/recoveries/[id]/status
 *
 * The owning SRT walks the recovery lifecycle from the field: On Site when
 * they reach the vehicle, Recovered when it's on the way out. RECOVERED
 * auto-claims the SRT incentive (timesheet + ledger) — the report form, when
 * filed, replaces the auto figures.
 *
 * Owner-only: the caller must hold the case (assigned_to or an active
 * dispatch). Idempotent — re-pressing the current status succeeds unchanged.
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

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid body' },
        { status: 400 },
      );
    }
    const nextStatus = parsed.data.recoveryStatus;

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

    // Ownership: an active dispatch for the caller, or assigned_to bridging
    // to the caller's web identity by email.
    const pool = await getReadPool();
    const callerWebUser = await resolveMobileCallerWebUser(pool, caller.email);
    if (!callerWebUser || !canClaimMobileRecovery(callerWebUser)) {
      return NextResponse.json(
        { success: false, error: 'Only SRT or recovery team users can update recovery status' },
        { status: 403 },
      );
    }

    const myDispatch = await db.mobileDispatch.findFirst({
      where: {
        caseType: 'BREAKDOWN',
        caseId: id,
        mobileUserId: caller.id,
        status: { notIn: ['CANCELLED', 'COMPLETED'] },
      },
      select: { id: true },
    });
    const isOwner =
      myDispatch != null ||
      (existing.assignedTo != null && callerWebUser?.id === existing.assignedTo);
    if (!isOwner) {
      return NextResponse.json(
        { success: false, error: 'Accept the case before updating its status' },
        { status: 403 },
      );
    }

    const current = existing.recoveryStatus ?? 'DISPATCHED';
    if (current === nextStatus) {
      return NextResponse.json({ success: true, data: { recoveryStatus: nextStatus } });
    }
    if (!ALLOWED[nextStatus].includes(current)) {
      return NextResponse.json(
        { success: false, error: `Cannot move from ${current} to ${nextStatus}` },
        { status: 409 },
      );
    }

    await db.breakdownCase.update({ where: { id }, data: { recoveryStatus: nextStatus } });

    // Mirror onto the source planner job's Journey — best-effort.
    const srtName = callerWebUser?.full_name || caller.fullName || caller.email;
    recordRecoveryAction(id, {
      action: 'RECOVERY_STATUS',
      reason: nextStatus === 'ONSITE' ? `On site — ${srtName}` : `Recovered — ${srtName}`,
      detail: nextStatus,
      actorName: srtName,
      actorEmail: caller.email,
    }).catch((e) => console.error('[mobile/recoveries/status] journey write failed:', e));

    if (nextStatus === 'RECOVERED') {
      try {
        await autoClaimRecovery({
          caseId: id,
          mobileUserId: caller.id,
          email: caller.email,
          fullName: caller.fullName,
        });
      } catch (claimErr) {
        console.error('[mobile/recoveries/status] auto-claim failed:', claimErr);
      }
    }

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
          summary: `Recovery status → ${nextStatus} (mobile)`,
        },
      ).catch((e) => console.error('[mobile/recoveries/status] audit failed:', e));
    }

    return NextResponse.json({ success: true, data: { recoveryStatus: nextStatus } });
  } catch (error) {
    console.error('[mobile/recoveries/status]', error);
    return NextResponse.json({ success: false, error: 'Failed to update status' }, { status: 500 });
  }
}
