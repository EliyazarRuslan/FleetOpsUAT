/**
 * POST /api/breakdowns/[id]/dispatch
 *
 * Dispatch a breakdown case to a mobile app user. Resolves mobile_user.email
 * → web User.id and sets BreakdownCase.assignedTo so /api/mobile/assignments
 * returns it to the driver on their next refresh.
 *
 * Also sets recoveryStatus=DISPATCHED so the case shows up in the recovery
 * tracker alongside other dispatched units. The actual mobile push is not
 * wired yet (FCM stubbed out for local dev) — the driver discovers the
 * assignment when they pull-to-refresh in the app.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { RECOVERY_WRITE_ROLES } from '../../access';
import { db } from '@/server/db';
import { logActionAudit } from '@/server/audit';
import { REPLACEMENT_REQUIRED_ERROR } from '@/lib/replacementGate';
import { breakdownCaseAwaitsReplacement } from '@/server/replacements/breakdownGate';

const dispatchSchema = z.object({
  mobileUserId: z.string().min(1).max(100),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const dispatcher = await requireModuleAction(request, 'recoveries', 'dispatch', {
      legacyRoles: RECOVERY_WRITE_ROLES,
    });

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

    const webUser = await db.user.findUnique({
      where: { email: mobileUser.email },
      select: { id: true, status: true },
    });

    if (!webUser) {
      return NextResponse.json(
        {
          success: false,
          error:
            'No matching web user. Create a web user with the same email as the mobile account before dispatching.',
        },
        { status: 409 },
      );
    }
    if (webUser.status !== 'active') {
      return NextResponse.json(
        { success: false, error: 'Matching web user is not active' },
        { status: 400 },
      );
    }

    const existing = await db.breakdownCase.findUnique({
      where: { id },
      select: { id: true, status: true },
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Breakdown case not found' },
        { status: 404 },
      );
    }
    if (existing.status !== 'OPEN') {
      return NextResponse.json(
        { success: false, error: 'Cannot dispatch a non-OPEN case' },
        { status: 400 },
      );
    }

    // Replacement gate — a case whose source detailing job is marked as
    // needing a replacement vehicle cannot be dispatched to a CCR/SRT until
    // the plate is assigned (same rule as the detailing board).
    if (await breakdownCaseAwaitsReplacement(id)) {
      return NextResponse.json(
        { success: false, error: REPLACEMENT_REQUIRED_ERROR },
        { status: 409 },
      );
    }

    const updated = await db.breakdownCase.update({
      where: { id },
      data: {
        assignedTo: webUser.id,
        recoveryStatus: 'DISPATCHED',
      },
      select: {
        id: true,
        assignedTo: true,
        recoveryStatus: true,
      },
    });

    // Mirror into fc_mobile_dispatches so the mobile queue can union breakdown
    // + detailing through one source. Idempotent — re-dispatching resets status.
    await db.mobileDispatch.upsert({
      where: {
        caseType_caseId_mobileUserId: {
          caseType: 'BREAKDOWN',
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
        caseType: 'BREAKDOWN',
        caseId: id,
        mobileUserId: mobileUser.id,
        status: 'DISPATCHED',
        dispatchedBy: dispatcher.userId,
      },
    });

    logActionAudit(dispatcher, {
      action: 'UPDATE', module: 'recoveries', recordTable: 'BreakdownCase', recordId: id,
      summary: `Dispatched breakdown ${id} to ${mobileUser.fullName || mobileUser.email}`,
    }).catch((e) => console.error('[breakdowns dispatch] audit failed:', e));

    return NextResponse.json({
      success: true,
      data: {
        ...updated,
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
    console.error('[dispatch] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to dispatch' },
      { status: 500 },
    );
  }
}
