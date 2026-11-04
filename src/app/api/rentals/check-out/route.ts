import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { recordRentalEvent } from '@/server/rentalEvents';
import { issueVoucher } from '@/server/voucherIssue';
import { logActionAudit } from '@/server/audit';
import { guardBooking, holdResponseExtra, recordBookingOverride } from '@/server/accidents/bookingHold';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { consumePreOpen } from '@/server/preopen/consume';
import {
  guardPreOpen, preOpenResponseExtra, recordPreOpenOverride, recordPreOpenWarning, type PreOpenGuard,
} from '@/server/preopen/guard';
import type { AuthUser } from '@/types/auth';
import { z } from 'zod';

const checkOutSchema = z.object({
  vehicleNumber: z.string().min(1).max(50),
  bookingId: z.string().max(100).optional(),
  mileage: z.number().int().nonnegative().optional(),
  fuelLevel: z.string().max(20).optional(),
  checklist: z.record(z.string(), z.union([z.boolean(), z.string()])).optional(),
  customerSignature: z.string().max(2_000_000).optional(),
  gps: z.object({ lat: z.number(), lon: z.number() }).optional(),
  notes: z.string().max(1000).optional(),
  issueVoucher: z.boolean().optional(),
  voucherType: z.string().max(32).optional(),
  voucherAmount: z.number().nonnegative().optional(),
});

// The Open Rentals job (Prisma jobs.id, OPEN_RENTAL_HANDOFF) of this handover;
// CheckOutModal sends it only with the pre-open flag on, and it is parsed only
// when the flag is on, so off it is ignored. The guard resolves it to the
// plate's Command Center job, so this check-out and the CCR's Delivered
// consume on the same `job:<id>` (open question 12).
const preOpenJobIdSchema = z.string().trim().min(1).max(100).optional();

const WHERE = 'Rental check-out';

/**
 * Pre-open after the hand-out is recorded (plan Task 4.4): a warned hand-out
 * writes a WARN event; a clear or overridden one consumes the QC pass. CLEAR
 * (flag off, schema absent) and SAME_HANDOVER do nothing. Neither call throws.
 */
async function afterPreOpenHandover(guard: PreOpenGuard, user: AuthUser, plate: string, eventId: number): Promise<void> {
  if (!guard.ok || !guard.state || guard.state.kind === 'SAME_HANDOVER') return;
  const actor = { userId: user.userId };
  const ref = guard.handoverRef ?? `event:${eventId}`;
  if (guard.mode === 'warn') {
    await recordPreOpenWarning(guard, actor, { where: WHERE, ref });
    return;
  }
  await consumePreOpen({
    plate, kind: guard.override ? 'OVERRIDE' : 'RENTAL_CHECK_OUT', ref, actor, guardKind: guard.state.kind,
  });
}

export async function POST(request: NextRequest) {
  try {
    // Web caller is the Open Rentals CheckOutModal; the mobile twin lives on
    // /api/mobile/rentals/check-out with bearer auth.
    const user = await requireModuleAction(request, 'open-rentals', 'check-out', {
      legacyRoles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'sales_exec'],
    });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = checkOutSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const data = parsed.data;

    const vehicle = await db.vehicle.findUnique({
      where: { vehicleNumber: data.vehicleNumber },
      select: { id: true },
    });
    if (!vehicle) {
      return NextResponse.json({ success: false, error: `Vehicle ${data.vehicleNumber} not found` }, { status: 404 });
    }

    // Accident booking guard (flag-gated): the vehicle is being handed out.
    const holdGuard = await guardBooking(user, [data.vehicleNumber], body.accidentHoldOverride);
    if (!holdGuard.ok) return holdGuard.response;

    // Pre-open guard (flag-gated): the QC sign-off must cover this hand-out.
    const handoffJobId = preopenQcEnabled() ? preOpenJobIdSchema.safeParse(body.preOpenJobId) : null;
    if (handoffJobId && !handoffJobId.success) {
      return NextResponse.json({ success: false, error: 'Invalid pre-open job id' }, { status: 400 });
    }
    const preOpenGuard = await guardPreOpen(
      user, data.vehicleNumber, body.preOpenOverride, { handoffJobId: handoffJobId?.data ?? null },
    );
    if (!preOpenGuard.ok) return preOpenGuard.response;

    const auditCtx = { where: WHERE, ref: data.bookingId ? `booking ${data.bookingId}` : null };
    const overrideAuditFailed = await recordBookingOverride(holdGuard, user, auditCtx);
    if (overrideAuditFailed) return overrideAuditFailed;
    const preOpenAuditFailed = await recordPreOpenOverride(preOpenGuard, user, auditCtx);
    if (preOpenAuditFailed) return preOpenAuditFailed;

    // Record the movement event (vehicle handed to customer).
    const eventId = await recordRentalEvent({
      eventType: 'CHECK_OUT',
      assetId: vehicle.id,
      bookingId: data.bookingId ?? null,
      vehicleStatus: 'SHORT_TERM',
      mileageReading: data.mileage ?? null,
      fuelLevel: data.fuelLevel ?? null,
      checklist: data.checklist ?? null,
      customerSignature: data.customerSignature ?? null,
      gps: data.gps ?? null,
      notes: data.notes ?? null,
      performedBy: user.userId,
    });

    // Transition vehicle to SHORT_TERM (on rent). Non-blocking — the vehicle
    // may already be in a non-transition-compatible state.
    await changeVehicleStatus({
      vehicleId: vehicle.id,
      newCode: 'SHORT_TERM',
      source: 'RENTAL_CHECK_OUT',
      actorUserId: user.userId,
      notes: data.bookingId ? `Rental check-out: ${data.bookingId}` : 'Rental check-out',
    }).catch(() => {});

    await afterPreOpenHandover(preOpenGuard, user, data.vehicleNumber, eventId);

    logActionAudit(user, {
      action: 'UPDATE', module: 'open-rentals', recordTable: 'rental_events', recordId: String(eventId),
      summary: `Checked out ${data.vehicleNumber}${data.bookingId ? ` for booking ${data.bookingId}` : ''}`,
    }).catch((e) => console.error('[rentals check-out] audit failed:', e));

    let voucherRef: string | undefined;
    if (data.issueVoucher) {
      try {
        const voucher = await issueVoucher({
          bookingId: data.bookingId,
          voucherType: data.voucherType ?? 'RENTAL_CHECKOUT',
          amount: data.voucherAmount,
          description: `Check-out voucher for ${data.vehicleNumber}`,
          createdBy: user.userId,
        });
        voucherRef = voucher.voucherRef;
      } catch (err) {
        console.error('check-out voucher issue failed:', err);
      }
    }

    return NextResponse.json({ success: true, data: { eventId, voucherRef }, ...holdResponseExtra(holdGuard), ...preOpenResponseExtra(preOpenGuard) }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('rental check-out failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to record check-out' }, { status: 500 });
  }
}
