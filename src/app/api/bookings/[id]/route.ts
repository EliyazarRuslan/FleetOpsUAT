import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { db } from '@/server/db';
import { logActionAudit } from '@/server/audit';
import { z } from 'zod';

const TRANSITIONS: Record<string, string[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const updateSchema = z.object({
  status: z.string().max(20),
});

/** Each lifecycle transition is its own grantable action. */
const STATUS_ACTIONS: Record<string, string> = {
  CONFIRMED: 'confirm',
  ACTIVE: 'activate',
  COMPLETED: 'complete',
  CANCELLED: 'cancel',
};

/** Pre-v2 allowlist for booking writes (was login-only). */
const BOOKING_ROLES = ['super_admin', 'branch_manager', 'cce', 'customer_service'] as const;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const action = STATUS_ACTIONS[parsed.data.status];
    if (!action) {
      return NextResponse.json({ success: false, error: `Unsupported status ${parsed.data.status}` }, { status: 400 });
    }
    const user = await requireModuleAction(request, 'bookings', action, { legacyRoles: [...BOOKING_ROLES] });

    const pool = await getPool();

    // Get current booking
    const current = await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .query('SELECT id, assetnum, status FROM bookings WHERE id = @id');

    if (current.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }

    const booking = current.recordset[0];
    const allowed = TRANSITIONS[booking.status] ?? [];

    if (!allowed.includes(parsed.data.status)) {
      return NextResponse.json(
        { success: false, error: `Cannot transition from ${booking.status} to ${parsed.data.status}` },
        { status: 400 },
      );
    }

    // Update booking status
    await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .input('status', sql.VarChar(20), parsed.data.status)
      .input('updated_by', sql.Int, user.userId)
      .query('UPDATE bookings SET status = @status, updated_at = GETDATE(), updated_by = @updated_by WHERE id = @id');

    logActionAudit(user, {
      action: 'UPDATE', module: 'bookings', recordTable: 'bookings', recordId: String(id),
      fieldName: 'status', oldValue: booking.status, newValue: parsed.data.status,
      summary: `Booking for ${booking.assetnum} moved ${booking.status} → ${parsed.data.status}`,
    }).catch((e) => console.error('[bookings PATCH] audit failed:', e));

    // Side effects based on new status
    const vehicleNumber = booking.assetnum;

    if (parsed.data.status === 'CONFIRMED') {
      // Reserve vehicle
      const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber } });
      if (vehicle) {
        await changeVehicleStatus({
          vehicleId: vehicle.id,
          newCode: 'RESERVED',
          source: 'BOOKING',
          actorUserId: user.userId,
          notes: `Reserved for booking ${id}`,
        }).catch(() => {});
      }
    }

    if (parsed.data.status === 'ACTIVE') {
      // Vehicle out — change to SHORT_TERM
      const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber } });
      if (vehicle) {
        await changeVehicleStatus({
          vehicleId: vehicle.id,
          newCode: 'SHORT_TERM',
          source: 'BOOKING',
          actorUserId: user.userId,
          notes: `Booking ${id} activated`,
        }).catch(() => {});
      }
    }

    if (parsed.data.status === 'COMPLETED') {
      // Vehicle returned — pending close
      const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber } });
      if (vehicle) {
        await changeVehicleStatus({
          vehicleId: vehicle.id,
          newCode: 'PENDING_CLOSE',
          source: 'BOOKING',
          actorUserId: user.userId,
          notes: `Booking ${id} completed`,
        }).catch(() => {});
      }
    }

    if (parsed.data.status === 'CANCELLED') {
      // Release reservation
      const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber } });
      if (vehicle) {
        await changeVehicleStatus({
          vehicleId: vehicle.id,
          newCode: 'AVAILABLE',
          source: 'BOOKING',
          actorUserId: user.userId,
          notes: `Booking ${id} cancelled`,
        }).catch(() => {});
      }
    }

    return NextResponse.json({ success: true, data: { status: parsed.data.status } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to update booking' }, { status: 500 });
  }
}
