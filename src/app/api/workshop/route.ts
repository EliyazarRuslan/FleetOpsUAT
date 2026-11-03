import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleAction } from '@/server/accessControl';
import { WORKSHOP_WRITE_ROLES } from './access';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { logActionAudit, logRowDiffAudit } from '@/server/audit';
import { findActiveWorkshopJob } from '@/server/workshop/findActiveWorkshopJob';
import { completeAccidentRepairForJob } from '@/server/accidents/statusSync';
import { z } from 'zod';

const REPAIR_TYPES = ['SERVICING', 'ACCIDENT_REPAIR', 'LTA_INSPECTION', 'GENERAL_REPAIR', 'BODY_WORK'] as const;

const createSchema = z.object({
  vehicleNumber: z.string().min(1).max(50),
  workshopName: z.string().min(1).max(255),
  repairType: z.enum(REPAIR_TYPES).default('SERVICING'),
  mileageIn: z.number().int().positive().optional(),
  estimatedReadyAt: z.iso.datetime().optional(),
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

const WS_AUDIT_FIELDS: Record<string, string> = {
  status: 'Status', quotationAmount: 'Quotation Amount', quotationStatus: 'Quotation Status',
  quotationNotes: 'Quotation Notes', estimatedReadyAt: 'Est. Ready', nextWorkshopJob: 'Next Job',
  mileageOut: 'Mileage Out', notes: 'Notes',
};

const updateSchema = z.object({
  status: z.string().max(32).optional(),
  quotationAmount: z.number().positive().optional(),
  quotationStatus: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
  quotationNotes: z.string().max(1000).optional(),
  estimatedReadyAt: z.iso.datetime().nullable().optional(),
  nextWorkshopJob: z.string().max(255).nullable().optional(),
  mileageOut: z.number().int().positive().optional(),
  notes: z.string().max(1000).optional(),
});

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'workshop', { legacyRoles: WORKSHOP_WRITE_ROLES });

    const url = new URL(request.url);
    const status = url.searchParams.get('status');
    const workshop = url.searchParams.get('workshop');
    const search = url.searchParams.get('q')?.trim();
    const includeAll = url.searchParams.get('includeCompleted') === '1';

    // Optional pagination. When no ?page is supplied we preserve the existing
    // behaviour (newest 200 jobs) so the workshop page keeps loading all rows.
    // When a page is supplied, OFFSET via Prisma skip/take. limit defaults to
    // 50 and is capped at 200.
    const pageParam = url.searchParams.get('page');
    const limitParam = url.searchParams.get('limit');
    const hasPaging = pageParam !== null || limitParam !== null;
    const page = Math.max(1, Number.parseInt(pageParam ?? '1', 10) || 1);
    const limit = Math.min(
      200,
      Math.max(1, Number.parseInt(limitParam ?? '50', 10) || 50),
    );
    const take = hasPaging ? limit : 200;
    const skip = hasPaging ? (page - 1) * limit : 0;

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

    const [jobs, total] = await Promise.all([
      db.workshopJob.findMany({
        where,
        // id breaks check-in ties so OFFSET paging never repeats or skips a job.
        orderBy: [{ checkedInAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
        include: {
          vehicle: { select: { vehicleNumber: true, model: true, vehicleType: true, cceOwner: true } },
          createdBy: { select: { fullName: true } },
        },
      }),
      db.workshopJob.count({ where }),
    ]);

    // Compute days in workshop
    const now = Date.now();
    const data = jobs.map((j) => ({
      ...j,
      daysInWorkshop: Math.floor((now - j.checkedInAt.getTime()) / 86_400_000),
    }));

    return NextResponse.json({
      success: true,
      data,
      meta: { total, page, limit: take, paginated: hasPaging },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to load workshop jobs' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'workshop', 'check-in', { legacyRoles: WORKSHOP_WRITE_ROLES });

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

    // Dedupe: one active workshop job per vehicle, whatever the workshop
    // (see findActiveWorkshopJob for why the rule is per vehicle).
    const existingActive = await findActiveWorkshopJob(vehicle.id);
    if (existingActive) {
      return NextResponse.json(
        { success: false, error: `Vehicle ${vehicleNumber} already has an active job at ${existingActive.workshopName} (status: ${existingActive.status})` },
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

    logActionAudit(user, {
      action: 'CREATE', module: 'workshop', recordTable: 'WorkshopJob', recordId: wsJob.id,
      summary: `Checked in ${vehicleNumber} to ${workshopName} (${repairType})`,
    }).catch((e) => console.error('[workshop POST] audit failed:', e));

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
    const user = await requireModuleAction(request, 'workshop', 'status-change', { legacyRoles: WORKSHOP_WRITE_ROLES });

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
      // Allow direct CHECK_IN/PENDING → COMPLETED for ACCIDENT_REPAIR (quick close from Accidents flow).
      const isAccidentFastClose = parsed.data.status === 'COMPLETED'
        && existing.repairType === 'ACCIDENT_REPAIR'
        && ['CHECK_IN', 'PENDING', 'ONGOING', 'ADDITIONAL_QUOTE'].includes(existing.status);
      if (!allowed.includes(parsed.data.status) && !isAccidentFastClose) {
        return NextResponse.json(
          { success: false, error: `Cannot transition from ${existing.status} to ${parsed.data.status}` },
          { status: 400 },
        );
      }
    }

    const updates: Record<string, unknown> = { ...parsed.data };
    if (parsed.data.estimatedReadyAt) updates.estimatedReadyAt = new Date(parsed.data.estimatedReadyAt);
    if (parsed.data.nextWorkshopJob !== undefined) {
      updates.nextWorkshopJob = parsed.data.nextWorkshopJob?.trim() || null;
    }
    // Stamp completion time once — never overwrite an existing completedAt
    if (parsed.data.status === 'COMPLETED') updates.completedAt = existing.completedAt ?? new Date();

    const updated = await db.workshopJob.update({ where: { id }, data: updates });

    logRowDiffAudit(user, 'workshop', 'WorkshopJob', id, parsed.data, existing, WS_AUDIT_FIELDS)
      .catch((e) => console.error('[workshop PATCH] audit failed:', e));

    // If completed, transition vehicle back to PENDING_QC
    let statusSyncFailed = false;
    if (parsed.data.status === 'COMPLETED') {
      await changeVehicleStatus({
        vehicleId: existing.vehicleId,
        newCode: 'PENDING_QC',
        source: 'WORKSHOP_JOB',
        actorUserId: user.userId,
        notes: `Workshop completed: ${existing.workshopName}`,
      }).catch(() => {});

      // For accident repairs, flip the plate's legacy fc_accident_cases to
      // 'Repair Completed' (Repair Completed module) and move the incident
      // cases this job repaired to QC — see completeAccidentRepairForJob.
      if (existing.repairType === 'ACCIDENT_REPAIR') {
        try {
          const vehicle = await db.vehicle.findUnique({ where: { id: existing.vehicleId }, select: { vehicleNumber: true } });
          const vn = vehicle?.vehicleNumber;
          if (vn) await completeAccidentRepairForJob(id, vn, { userId: user.userId });
        } catch (err) {
          // Reported, not swallowed: the booking guard reads the repaired band
          // as QC meanwhile, so the vehicle stays held until the office clears it.
          statusSyncFailed = true;
          console.error('[workshop PATCH] accident case sync failed:', err);
        }
      }
    }

    return NextResponse.json({ success: true, data: updated, ...(statusSyncFailed ? { statusSync: 'failed' } : {}) });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to update workshop job' }, { status: 500 });
  }
}
