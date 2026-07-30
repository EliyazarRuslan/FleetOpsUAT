import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { VEHICLE_STATUS_CODES } from '@/server/status/transitions';
import { logActionAudit } from '@/server/audit';
import { z } from 'zod';

const statusSchema = z.object({
  code: z.enum(VEHICLE_STATUS_CODES),
  dateOut: z.iso.datetime().nullable().optional(),
  dateReadyToReturn: z.iso.datetime().nullable().optional(),
  workshopName: z.string().max(255).nullable().optional(),
  replacementForVehicleId: z.string().max(100).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'fleet-listing', 'status-change', {
      legacyRoles: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'],
    });

    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { code, dateOut, dateReadyToReturn, workshopName, replacementForVehicleId, notes } = parsed.data;

    const result = await changeVehicleStatus({
      vehicleId: id,
      newCode: code,
      actorUserId: user.userId,
      dateOut: dateOut ? new Date(dateOut) : undefined,
      dateReadyToReturn: dateReadyToReturn ? new Date(dateReadyToReturn) : undefined,
      workshopName,
      replacementForVehicleId,
      notes,
    });

    logActionAudit(user, {
      action: 'UPDATE', module: 'fleet-listing', recordTable: 'VehicleStatus', recordId: id,
      oldValue: result.previousCode ?? undefined, newValue: result.newCode,
      summary: `Vehicle ${id}: ${result.previousCode ?? 'NONE'} → ${result.newCode}`,
    }).catch((e) => console.error('[fleet status PATCH] audit failed:', e));

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    if (error instanceof Error && error.message.startsWith('Invalid transition')) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return NextResponse.json({ success: false, error: 'Status change failed' }, { status: 500 });
  }
}
