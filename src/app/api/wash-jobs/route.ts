import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleCreate } from '@/server/accessControl';
import { db } from '@/server/db';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';
import { z } from 'zod';

// Pre-v2 allowlist: POST was login-only, this is the intended audience.
const WASH_CREATE_ROLES: Role[] = [
  'super_admin', 'branch_manager', 'rental_officer', 'wash_vendor',
  'inspector', 'cce', 'customer_service',
];

const createSchema = z.object({
  vehicleNumber: z.string().min(1).max(50),
  washVendor: z.string().min(1).max(255),
  notes: z.string().max(1000).optional(),
});

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'wash-jobs', { legacyRoles: WASH_CREATE_ROLES });

    // Wash jobs are stored as jobs with jobType = 'WASH'
    // branchCode holds washVendor, coordinatorName holds notes (legacy field reuse)
    const jobs = await db.job.findMany({
      where: { jobType: 'WASH' },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        sourceVehicle: { select: { vehicleNumber: true, model: true } },
      },
    });

    const data = jobs.map((j) => ({
      id: j.id,
      title: j.title,
      status: j.status,
      washVendor: j.branchCode,
      notes: j.coordinatorName,
      createdAt: j.createdAt,
      sourceVehicle: j.sourceVehicle,
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to load wash jobs' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleCreate(request, 'wash-jobs', { legacyRoles: WASH_CREATE_ROLES });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber: parsed.data.vehicleNumber } });
    if (!vehicle) {
      return NextResponse.json({ success: false, error: `Vehicle ${parsed.data.vehicleNumber} not found` }, { status: 404 });
    }

    const job = await db.job.create({
      data: {
        jobType: 'WASH',
        title: `Wash — ${parsed.data.vehicleNumber} at ${parsed.data.washVendor}`,
        status: 'PENDING',
        priority: 'NORMAL',
        branchCode: parsed.data.washVendor,
        sourceVehicleId: vehicle.id,
        coordinatorName: parsed.data.notes ?? null,
        createdByUserId: user.userId,
      },
    });

    await db.vehicleEvent.create({
      data: {
        vehicleId: vehicle.id,
        jobId: job.id,
        actorUserId: user.userId,
        eventType: 'WASH_SCHEDULED',
        eventSummary: `Wash scheduled at ${parsed.data.washVendor}`,
      },
    });

    logActionAudit(user, {
      action: 'CREATE', module: 'wash-jobs', recordTable: 'Job', recordId: job.id,
      summary: `Wash scheduled for ${parsed.data.vehicleNumber} at ${parsed.data.washVendor}`,
    }).catch((e) => console.error('[wash-jobs POST] audit failed:', e));

    return NextResponse.json({ success: true, data: job }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to create wash job' }, { status: 500 });
  }
}
