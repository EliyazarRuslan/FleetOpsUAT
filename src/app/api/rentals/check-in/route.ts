import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { recordRentalEvent } from '@/server/rentalEvents';
import { issueVoucher } from '@/server/voucherIssue';
import { finalizeOpenRentalClose } from '@/server/closeRental';
import { logActionAudit } from '@/server/audit';
import { lapsePreOpen } from '@/server/preopen/consume';
import { z } from 'zod';

const checkInSchema = z.object({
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
  /** When true, free the vehicle in fleet listing (customer → IDLE). */
  moveToIdle: z.boolean().optional(),
  /** OPEN_RENTAL_HANDOFF job to complete after a successful return. */
  openRentalJobId: z.string().max(100).optional(),
  /** Planner detailing job id (mobile open-rental flow). */
  detailingJobId: z.string().max(100).optional(),
});

export async function POST(request: NextRequest) {
  try {
    // Web caller is the Close Rentals surface (open-rentals CheckInModal); the
    // mobile twin lives on /api/mobile/rentals/check-in with bearer auth.
    const user = await requireModuleAction(request, 'close-rentals', 'check-in', {
      legacyRoles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'sales_exec'],
    });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = checkInSchema.safeParse(body);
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

    // Record the movement event (vehicle returned by customer).
    const eventId = await recordRentalEvent({
      eventType: 'CHECK_IN',
      assetId: vehicle.id,
      bookingId: data.bookingId ?? null,
      vehicleStatus: 'AVAILABLE',
      mileageReading: data.mileage ?? null,
      fuelLevel: data.fuelLevel ?? null,
      checklist: data.checklist ?? null,
      customerSignature: data.customerSignature ?? null,
      gps: data.gps ?? null,
      notes: data.notes ?? null,
      performedBy: user.userId,
    });

    // Transition vehicle back to AVAILABLE. Non-blocking.
    await changeVehicleStatus({
      vehicleId: vehicle.id,
      newCode: 'AVAILABLE',
      source: 'RENTAL_CHECK_IN',
      actorUserId: user.userId,
      notes: data.bookingId ? `Rental check-in: ${data.bookingId}` : 'Rental check-in',
    }).catch(() => {});

    logActionAudit(user, {
      action: 'UPDATE', module: 'close-rentals', recordTable: 'rental_events', recordId: String(eventId),
      summary: `Closed rental for ${data.vehicleNumber}`,
    }).catch((e) => console.error('[rentals check-in] audit failed:', e));

    // Pre-open (owner decision Q1): a physical return lapses an unconsumed QC
    // pass. Flag off = immediate no-op; never blocks the return.
    await lapsePreOpen({ plate: data.vehicleNumber, ref: `event:${eventId}`, actor: { userId: user.userId } })
      .catch((e) => console.error('[rentals check-in] pre-open lapse failed:', e));

    if (data.moveToIdle || data.openRentalJobId || data.detailingJobId) {
      await finalizeOpenRentalClose({
        vehicleNumber: data.vehicleNumber,
        actorUserId: user.userId,
        moveToIdle: data.moveToIdle ?? false,
        openRentalJobId: data.openRentalJobId,
        detailingJobId: data.detailingJobId,
      }).catch((err) => {
        console.error('check-in finalizeOpenRentalClose failed:', err);
      });
    }

    let voucherRef: string | undefined;
    if (data.issueVoucher) {
      try {
        const voucher = await issueVoucher({
          bookingId: data.bookingId,
          voucherType: data.voucherType ?? 'RENTAL_RETURN',
          amount: data.voucherAmount,
          description: `Return voucher for ${data.vehicleNumber}`,
          createdBy: user.userId,
        });
        voucherRef = voucher.voucherRef;
      } catch (err) {
        console.error('check-in voucher issue failed:', err);
      }
    }

    return NextResponse.json({ success: true, data: { eventId, voucherRef } }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('rental check-in failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to record check-in' }, { status: 500 });
  }
}
