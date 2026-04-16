import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { z } from 'zod';

const REPAIR_TYPES = ['SERVICING', 'ACCIDENT_REPAIR', 'LTA_INSPECTION', 'GENERAL_REPAIR', 'BODY_WORK'] as const;

const createSchema = z.object({
  vehicleNumber: z.string().min(1).max(50),
  workshopName: z.string().min(1).max(255),
  repairType: z.enum(REPAIR_TYPES).default('SERVICING'),
  mileageIn: z.number().int().positive().optional(),
  estimatedReadyAt: z.string().datetime().optional(),
  notes: z.string().max(1000).optional(),
  jobId: z.string().max(100).optional(),
});

const WS_STATUS_TRANSITIONS: Record<string, string[]> = {
  CHECK_IN: ['PENDING', 'ONGOING', 'CANCELLED'],
  PENDING: ['ONGOING', 'CANCELLED'],
  ONGOING: ['COMPLETED', 'ADDITIONAL_QUOTE', 'CANCELLED'],
  ADDITIONAL_QUOTE: ['ONGOING', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const updateSchema = z.object({
  status: z.string().max(32).optional(),
  quotationAmount: z.number().positive().optional(),
  quotationStatus: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
  quotationNotes: z.string().max(1000).optional(),
  estimatedReadyAt: z.string().datetime().optional(),
  mileageOut: z.number().int().positive().optional(),
  notes: z.string().max(1000).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const status = url.searchParams.get('status');
    const workshop = url.searchParams.get('workshop');
    const search = url.searchParams.get('q')?.trim();
    const includeAll = url.searchParams.get('includeCompleted') === '1';

    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    else if (!includeAll) where.status = { notIn: ['COMPLETED', 'CANCELLED'] };
    if (workshop) where.workshopName = { contains: workshop };

    // Free-text search across vehicle number/model/cce, workshop, repair type, WO, notes
    if (search) {
      where.OR = [
        { workshopName: { contains: search } },
        { repairType: { contains: search } },
        { workOrderNumber: { contains: search } },
        { notes: { contains: search } },
        { vehicle: { vehicleNumber: { contains: search } } },
        { vehicle: { model: { contains: search } } },
        { vehicle: { cceOwner: { contains: search } } },
      ];
    }

    const jobs = await db.workshopJob.findMany({
      where,
      orderBy: { checkedInAt: 'desc' },
      take: 200,
      include: {
        vehicle: { select: { vehicleNumber: true, model: true, vehicleType: true, cceOwner: true } },
        createdBy: { select: { fullName: true } },
      },
    });

    // Compute days in workshop
    const now = Date.now();
    const data = jobs.map((j) => ({
      ...j,
      daysInWorkshop: Math.floor((now - j.checkedInAt.getTime()) / 86_400_000),
    }));

    return NextResponse.json({ success: true, data });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load workshop jobs' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { vehicleNumber, workshopName, repairType, mileageIn, estimatedReadyAt, notes, jobId } = parsed.data;

    const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber } });
    if (!vehicle) {
      return NextResponse.json({ success: false, error: `Vehicle ${vehicleNumber} not found` }, { status: 404 });
    }

    // Dedupe: reject if active job already exists for same vehicle + workshop
    const existingActive = await db.workshopJob.findFirst({
      where: {
        vehicleId: vehicle.id,
        workshopName,
        status: { notIn: ['COMPLETED', 'CANCELLED'] },
      },
      select: { id: true, status: true },
    });
    if (existingActive) {
      return NextResponse.json(
        { success: false, error: `Vehicle ${vehicleNumber} already has an active job at ${workshopName} (status: ${existingActive.status})` },
        { status: 409 },
      );
    }

    // Create workshop job
    const wsJob = await db.workshopJob.create({
      data: {
        vehicleId: vehicle.id,
        jobId,
        workshopName,
        repairType,
        mileageIn,
        status: 'CHECK_IN',
        estimatedReadyAt: estimatedReadyAt ? new Date(estimatedReadyAt) : null,
        notes,
        createdByUserId: user.userId,
      },
    });

    // Transition vehicle to WORKSHOP status
    await changeVehicleStatus({
      vehicleId: vehicle.id,
      newCode: 'WORKSHOP',
      source: 'WORKSHOP_JOB',
      actorUserId: user.userId,
      workshopName,
      notes: `WO: ${wsJob.id} — ${repairType}`,
    }).catch(() => {
      // Vehicle may already be in a non-transition-compatible state — non-blocking
    });

    return NextResponse.json({ success: true, data: wsJob }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to create workshop job' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (!id) return NextResponse.json({ success: false, error: 'Missing workshop job ID' }, { status: 400 });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const existing = await db.workshopJob.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

    // Validate status transition
    if (parsed.data.status) {
      const allowed = WS_STATUS_TRANSITIONS[existing.status] ?? [];
      if (!allowed.includes(parsed.data.status)) {
        return NextResponse.json(
          { success: false, error: `Cannot transition from ${existing.status} to ${parsed.data.status}` },
          { status: 400 },
        );
      }
    }

    const updates: Record<string, unknown> = { ...parsed.data };
    if (parsed.data.estimatedReadyAt) updates.estimatedReadyAt = new Date(parsed.data.estimatedReadyAt);
    if (parsed.data.status === 'COMPLETED') updates.completedAt = new Date();

    const updated = await db.workshopJob.update({ where: { id }, data: updates });

    // If completed, transition vehicle back to PENDING_QC
    if (parsed.data.status === 'COMPLETED') {
      await changeVehicleStatus({
        vehicleId: existing.vehicleId,
        newCode: 'PENDING_QC',
        source: 'WORKSHOP_JOB',
        actorUserId: user.userId,
        notes: `Workshop completed: ${existing.workshopName}`,
      }).catch(() => {});
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to update workshop job' }, { status: 500 });
  }
}
