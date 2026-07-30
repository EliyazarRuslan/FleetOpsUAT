import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { db } from '@/server/db';
import { z } from 'zod';

/** Pre-v2 allowlist for replacement assignment writes (was login-only). */
const LEGACY_WRITE_ROLES = [
  'super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce', 'traffic_controller',
] as const;

const createSchema = z.object({
  sourceVehicleNumber: z.string().min(1).max(50),
  replacementVehicleNumber: z.string().min(1).max(50),
  jobId: z.string().optional(),
  notes: z.string().max(1000).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const assignments = await db.replacementAssignment.findMany({
      where: { status: { in: ['PLANNED', 'ACTIVE'] } },
      orderBy: { assignedAt: 'desc' },
      take: 50,
      include: {
        sourceVehicle: { select: { vehicleNumber: true, model: true } },
        replacementVehicle: { select: { vehicleNumber: true, model: true } },
      },
    });

    return NextResponse.json({ success: true, data: assignments });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load replacements' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'vehicle-availability', 'assign-replacement', {
      legacyRoles: [...LEGACY_WRITE_ROLES],
    });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { sourceVehicleNumber, replacementVehicleNumber, jobId, notes } = parsed.data;

    const sourceVehicle = await db.vehicle.findUnique({ where: { vehicleNumber: sourceVehicleNumber } });
    if (!sourceVehicle) {
      return NextResponse.json({ success: false, error: `Source vehicle ${sourceVehicleNumber} not found` }, { status: 404 });
    }

    const replacementVehicle = await db.vehicle.findUnique({ where: { vehicleNumber: replacementVehicleNumber } });
    if (!replacementVehicle) {
      return NextResponse.json({ success: false, error: `Replacement vehicle ${replacementVehicleNumber} not found` }, { status: 404 });
    }

    const assignment = await db.replacementAssignment.create({
      data: {
        sourceVehicleId: sourceVehicle.id,
        replacementVehicleId: replacementVehicle.id,
        jobId: jobId ?? null,
        status: 'PLANNED',
        notes,
      },
    });

    // Log events for both vehicles
    const eventData = {
      actorUserId: user.userId,
      eventType: 'REPLACEMENT_ASSIGNED' as const,
    };
    await db.vehicleEvent.createMany({
      data: [
        { ...eventData, vehicleId: sourceVehicle.id, eventSummary: `Replacement assigned: ${replacementVehicleNumber}` },
        { ...eventData, vehicleId: replacementVehicle.id, eventSummary: `Assigned as replacement for ${sourceVehicleNumber}` },
      ],
    });

    return NextResponse.json({ success: true, data: assignment }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to create replacement' }, { status: 500 });
  }
}
