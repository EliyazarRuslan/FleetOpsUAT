import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { resolveWebUserId } from '@/lib/mobile/resolveWebUserId';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { recordRentalEvent, type RentalEventType } from '@/server/rentalEvents';
import { lapsePreOpen } from '@/server/preopen/consume';

/**
 * POST /api/mobile/rentals/pickup  (mobile bearer auth)
 *
 * Field-staff twin of /api/rentals/pickup. Records a PICKUP rental_events row
 * for a vehicle collected FROM a customer and returns it to the fleet
 * (AVAILABLE, best-effort). `performed_by` is resolved from the mobile user's
 * email → web `users.id`.
 */

const pickupSchema = z.object({
  vehicleNumber: z.string().trim().min(1, 'Vehicle number is required').max(50),
  customerCode: z.string().max(50).optional(),
  mileage: z.number().int().nonnegative().max(9_999_999).optional(),
  fuelLevel: z.string().max(20).optional(),
  checklist: z.record(z.string(), z.union([z.boolean(), z.string()])).optional(),
  notes: z.string().max(1000).optional(),
  gps: z.object({ lat: z.number(), lon: z.number() }).optional(),
});

const PICKUP = 'PICKUP' as RentalEventType;

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const json = await request.json().catch(() => null);
    const parsed = pickupSchema.safeParse(json);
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
    if (data.customerCode) checklist.customerCode = data.customerCode;

    const eventId = await recordRentalEvent({
      eventType: PICKUP,
      assetId: vehicle.id,
      vehicleStatus: 'AVAILABLE',
      mileageReading: data.mileage ?? null,
      fuelLevel: data.fuelLevel ?? null,
      checklist: Object.keys(checklist).length > 0 ? checklist : null,
      gps: data.gps ?? null,
      notes: data.notes ?? null,
      performedBy,
    });

    // Pre-open (owner decision Q1): a physical return lapses an unconsumed QC
    // pass. Flag off = immediate no-op; never blocks the pickup.
    await lapsePreOpen({ plate: data.vehicleNumber, ref: `event:${eventId}`, actor: { userId: performedBy, mobileUserId: mobileUser.id } })
      .catch((e) => console.error('[mobile rentals/pickup] pre-open lapse failed:', e));

    await changeVehicleStatus({
      vehicleId: vehicle.id,
      newCode: 'AVAILABLE',
      source: 'RENTAL_PICKUP',
      actorUserId: performedBy,
      notes: data.notes ?? 'Picked up from customer',
    }).catch(() => {});

    return NextResponse.json({ success: true, data: { eventId } }, { status: 201 });
  } catch (err) {
    console.error('[mobile rentals/pickup] failed:', err);
    return NextResponse.json({ success: false, error: 'Failed to record pickup' }, { status: 500 });
  }
}
