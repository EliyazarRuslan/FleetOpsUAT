import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { db } from '@/server/db';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';

/**
 * POST /api/fleet/vehicle-return
 *
 * Marks a customer-assigned vehicle as returned:
 *   1. Logs a VEHICLE_RETURNED movement event (prior customer + return date).
 *   2. Sets fc_fleet_listing.customer_name = 'IDLE' so the vehicle moves into
 *      the IDLE Vehicle tab and the Vehicle Movement History.
 */
const schema = z.object({
  vehicleNumber: z.string().min(1).max(50),
  returnDate: z.string().min(1).max(40), // YYYY-MM-DD or ISO
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'fleet-listing', 'vehicle-return', {
      legacyRoles: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'],
    });

    const body = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const { vehicleNumber, returnDate } = parsed.data;

    const occurredAt = new Date(returnDate.length === 10 ? `${returnDate}T00:00:00Z` : returnDate);
    if (Number.isNaN(occurredAt.getTime())) {
      return NextResponse.json({ success: false, error: 'Invalid return date' }, { status: 400 });
    }

    const pool = await getPool();

    // Current customer (the one we're returning from) — from the fleet listing.
    const cur = await pool.request()
      .input('vn', sql.VarChar(50), vehicleNumber)
      .query<{ customer_name: string | null }>('SELECT customer_name FROM fc_fleet_listing WHERE vehicle_no = @vn');
    if (cur.recordset.length === 0) {
      return NextResponse.json({ success: false, error: `Vehicle ${vehicleNumber} not found` }, { status: 404 });
    }
    const priorCustomer = cur.recordset[0]?.customer_name ?? null;

    if (priorCustomer && priorCustomer.toUpperCase() === 'IDLE') {
      return NextResponse.json({ success: false, error: `${vehicleNumber} is already IDLE` }, { status: 409 });
    }

    // Log the movement event (best-effort link to the vehicles row for history).
    const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber }, select: { id: true } });
    if (vehicle) {
      await db.vehicleEvent.create({
        data: {
          vehicleId: vehicle.id,
          actorUserId: user.userId,
          eventType: 'VEHICLE_RETURNED',
          eventSummary: `Returned from ${priorCustomer ?? 'customer'} → IDLE`,
          eventPayload: JSON.stringify({ movement: 'RETURNED', customer: priorCustomer, returnDate }),
          occurredAt,
        },
      }).catch(() => { /* non-blocking */ });
    }

    // Free the vehicle → IDLE.
    await pool.request()
      .input('vn', sql.VarChar(50), vehicleNumber)
      .query(`UPDATE fc_fleet_listing SET customer_name = 'IDLE', updated_at = GETDATE() WHERE vehicle_no = @vn`);

    logActionAudit(user, {
      action: 'UPDATE', module: 'fleet-listing', recordTable: 'fc_fleet_listing', recordId: vehicleNumber,
      oldValue: priorCustomer ?? undefined, newValue: 'IDLE',
      summary: `Returned ${vehicleNumber} from ${priorCustomer ?? 'customer'} → IDLE`,
    }).catch((e) => console.error('[vehicle-return POST] audit failed:', e));

    return NextResponse.json({ success: true, data: { vehicleNumber, priorCustomer, returnDate } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to mark return' },
      { status: 500 },
    );
  }
}
