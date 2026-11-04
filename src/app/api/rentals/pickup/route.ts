import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { recordRentalEvent, type RentalEventType } from '@/server/rentalEvents';
import { logActionAudit } from '@/server/audit';
import { lapsePreOpen } from '@/server/preopen/consume';

/**
 * POST /api/rentals/pickup  (web cookie auth)
 *
 * Record collecting a vehicle FROM a customer (a pickup / collection run).
 * Inserts a single PICKUP rental_events row and transitions the vehicle to
 * AVAILABLE (best-effort). Mirrors the conventions of /api/rentals/check-out.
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
    // No 'pickup' action exists in the Open Rentals catalog entry (reported as
    // drift) — gate on module visibility until one is added.
    const user = await requireModuleView(request, 'open-rentals', {
      legacyRoles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'sales_exec'],
    });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = pickupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const data = parsed.data;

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
      performedBy: user.userId,
    });

    // Pre-open (owner decision Q1): a physical return lapses an unconsumed QC
    // pass. Flag off = immediate no-op; never blocks the pickup.
    await lapsePreOpen({ plate: data.vehicleNumber, ref: `event:${eventId}`, actor: { userId: user.userId } })
      .catch((e) => console.error('[rentals pickup] pre-open lapse failed:', e));

    // Returned to the fleet — non-blocking.
    await changeVehicleStatus({
      vehicleId: vehicle.id,
      newCode: 'AVAILABLE',
      source: 'RENTAL_PICKUP',
      actorUserId: user.userId,
      notes: data.notes ?? 'Picked up from customer',
    }).catch(() => {});

    logActionAudit(user, {
      action: 'UPDATE', module: 'open-rentals', recordTable: 'rental_events', recordId: String(eventId),
      summary: `Picked up ${data.vehicleNumber}${data.customerCode ? ` from ${data.customerCode}` : ''}`,
    }).catch((e) => console.error('[rentals pickup] audit failed:', e));

    return NextResponse.json({ success: true, data: { eventId } }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('rental pickup failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to record pickup' }, { status: 500 });
  }
}
