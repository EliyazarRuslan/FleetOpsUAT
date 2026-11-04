import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { db } from '@/server/db';
import { resolveWebUserId } from '@/lib/mobile/resolveWebUserId';
import { recordRentalEvent } from '@/server/rentalEvents';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { finalizeOpenRentalClose } from '@/server/closeRental';
import { lapsePreOpen } from '@/server/preopen/consume';

/**
 * POST /api/mobile/rentals/check-in
 *
 * Mobile (bearer-auth) wrapper around the shared rental-event ledger. Records a
 * CHECK_IN — a vehicle returned by a customer — capturing odometer, fuel level,
 * a condition checklist, notes, photos, and the customer's confirmation.
 *
 * Mirrors the WEB cookie route (built concurrently) but authenticates via the
 * mobile JWT. `performed_by` is the web `users.id` resolved from the mobile
 * user's email — the two always match.
 */

const checklistSchema = z
  .object({
    tyres: z.boolean().optional(),
    body: z.boolean().optional(),
    interior: z.boolean().optional(),
    fuelCap: z.boolean().optional(),
    spare: z.boolean().optional(),
    docs: z.boolean().optional(),
  })
  .optional();

const bodySchema = z.object({
  vehicleNumber: z.string().trim().min(1, 'Vehicle number is required').max(50),
  bookingId: z.string().max(100).optional(),
  mileage: z.number().int().min(0).max(9_999_999).optional(),
  fuelLevel: z.string().max(20).optional(),
  checklist: checklistSchema,
  notes: z.string().max(2000).optional(),
  photoUrls: z
    .array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path'))
    .max(20)
    .optional(),
  customerConfirmed: z.boolean().optional(),
  customerName: z.string().max(255).optional(),
  moveToIdle: z.boolean().optional(),
  openRentalJobId: z.string().max(100).optional(),
  detailingJobId: z.string().max(100).optional(),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const json = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request body' },
        { status: 400 },
      );
    }
    const data = parsed.data;

    const performedBy = await resolveWebUserId(mobileUser.email);
    if (performedBy == null) {
      return NextResponse.json(
        { success: false, error: 'No matching web account found for your email.' },
        { status: 400 },
      );
    }

    const vehicle = await db.vehicle.findUnique({
      where: { vehicleNumber: data.vehicleNumber },
      select: { id: true },
    });
    if (!vehicle) {
      return NextResponse.json(
        { success: false, error: `Vehicle ${data.vehicleNumber} not found` },
        { status: 404 },
      );
    }

    const checklist: Record<string, boolean | string> = { ...(data.checklist ?? {}) };
    if (data.customerConfirmed != null) checklist.customerConfirmed = data.customerConfirmed;
    if (data.customerName) checklist.customerName = data.customerName;
    if (data.photoUrls && data.photoUrls.length > 0) {
      checklist.photoUrls = data.photoUrls.join(',');
    }

    const eventId = await recordRentalEvent({
      eventType: 'CHECK_IN',
      assetId: vehicle.id,
      bookingId: data.bookingId ?? data.detailingJobId ?? null,
      vehicleStatus: 'AVAILABLE',
      mileageReading: data.mileage ?? null,
      fuelLevel: data.fuelLevel ?? null,
      checklist: Object.keys(checklist).length > 0 ? checklist : null,
      customerSignature: data.customerConfirmed ? `Confirmed: ${data.customerName ?? 'Customer'}` : null,
      notes: data.notes ?? null,
      performedBy,
    });

    await changeVehicleStatus({
      vehicleId: vehicle.id,
      newCode: 'AVAILABLE',
      source: 'RENTAL_CHECK_IN',
      actorUserId: performedBy,
      notes: data.bookingId ? `Rental check-in: ${data.bookingId}` : 'Rental check-in',
    }).catch(() => {});

    // Pre-open (owner decision Q1): a physical return lapses an unconsumed QC
    // pass. Flag off = immediate no-op; never blocks the return.
    await lapsePreOpen({ plate: data.vehicleNumber, ref: `event:${eventId}`, actor: { userId: performedBy, mobileUserId: mobileUser.id } })
      .catch((e) => console.error('[mobile rentals/check-in] pre-open lapse failed:', e));

    if (data.moveToIdle || data.openRentalJobId || data.detailingJobId || data.bookingId) {
      await finalizeOpenRentalClose({
        vehicleNumber: data.vehicleNumber,
        actorUserId: performedBy,
        moveToIdle: data.moveToIdle ?? Boolean(data.detailingJobId || data.bookingId),
        openRentalJobId: data.openRentalJobId,
        detailingJobId: data.detailingJobId ?? data.bookingId,
      }).catch((err) => {
        console.error('[mobile rentals/check-in] finalizeOpenRentalClose failed:', err);
      });
    }

    return NextResponse.json({ success: true, data: { eventId } });
  } catch (err) {
    console.error('[mobile rentals/check-in] failed:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to record check-in' },
      { status: 500 },
    );
  }
}
