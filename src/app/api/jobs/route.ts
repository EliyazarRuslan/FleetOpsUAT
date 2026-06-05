import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { db } from '@/server/db';
import { pushJobCreated } from '@/server/events';
import { z } from 'zod';

/**
 * Job types per Workflow Rev 4:
 * - OPEN_RENTAL / CLOSE_RENTAL — rental lifecycle
 * - REPLACEMENT_DELIVERY — deliver replacement to customer
 * - WORKSHOP_SEND — send vehicle to workshop
 * - LTA_INSPECTION — statutory inspection
 * - SERVICING — periodic maintenance
 * - BREAKDOWN_RESPONSE — urgent breakdown
 * - RECOVERY — recovery team dispatch
 * - WASH — vehicle wash before handover
 * - EXCHANGE — vehicle exchange at customer site
 * - TEST_DRIVE — test drive / document delivery
 * - AD_HOC — catch-all for untyped jobs
 * - OPEN_RENTAL_HANDOFF — handoff to sales exec on open rental
 * - SELF_COLLECT_PREP — prep work for customer self-collection
 */
const JOB_TYPES = [
  'OPEN_RENTAL', 'CLOSE_RENTAL', 'REPLACEMENT_DELIVERY', 'WORKSHOP_SEND',
  'LTA_INSPECTION', 'SERVICING', 'BREAKDOWN_RESPONSE', 'RECOVERY',
  'WASH', 'EXCHANGE', 'TEST_DRIVE', 'AD_HOC', 'DETAILING', 'QC_INSPECTION',
  'COLLECTION', 'DELIVERY', 'REPLACEMENT',
  'OPEN_RENTAL_HANDOFF', 'SELF_COLLECT_PREP',
] as const;

const createSchema = z.object({
  jobType: z.enum(JOB_TYPES),
  title: z.string().min(1).max(255),
  sourceVehicleNumber: z.string().max(50).optional(),
  replacementVehicleNumber: z.string().max(50).optional(),
  scheduledStartAt: z.string().datetime().optional(),
  scheduledEndAt: z.string().datetime().optional(),
  coordinatorName: z.string().max(255).optional(),
  branchCode: z.string().max(50).optional(),
  priority: z.enum(['NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
  driverType: z.enum(['DRIVER', 'SELF_DRIVE', 'TOW', 'WORKSHOP_STAFF']).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const dateStr = url.searchParams.get('date');
    const status = url.searchParams.get('status');
    const jobType = url.searchParams.get('jobType');
    const isSelfCollectParam = url.searchParams.get('isSelfCollect');
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1'));
    const limit = Math.min(100, parseInt(url.searchParams.get('limit') ?? '50'));

    const where: Record<string, unknown> = {};

    if (dateStr) {
      const dayStart = new Date(dateStr);
      const dayEnd = new Date(dayStart.getTime() + 86_400_000);
      where.scheduledStartAt = { gte: dayStart, lt: dayEnd };
    }
    if (status) where.status = status;
    if (jobType) where.jobType = jobType;
    if (isSelfCollectParam === '1' || isSelfCollectParam === 'true') {
      where.isSelfCollect = true;
    }

    const [jobs, total] = await Promise.all([
      db.job.findMany({
        where,
        orderBy: { scheduledStartAt: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          sourceVehicle: { select: { vehicleNumber: true, model: true } },
          replacementVehicle: { select: { vehicleNumber: true, model: true } },
        },
      }),
      db.job.count({ where }),
    ]);

    return NextResponse.json({
      success: true,
      data: jobs,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load jobs' }, { status: 500 });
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

    const data = parsed.data;

    // Resolve vehicle IDs
    let sourceVehicleId: string | null = null;
    let replacementVehicleId: string | null = null;

    if (data.sourceVehicleNumber) {
      const v = await db.vehicle.findUnique({ where: { vehicleNumber: data.sourceVehicleNumber } });
      if (v) sourceVehicleId = v.id;
    }
    if (data.replacementVehicleNumber) {
      const v = await db.vehicle.findUnique({ where: { vehicleNumber: data.replacementVehicleNumber } });
      if (v) replacementVehicleId = v.id;
    }

    const job = await db.job.create({
      data: {
        jobType: data.jobType,
        title: data.title,
        status: 'PENDING',
        priority: data.priority,
        scheduledStartAt: data.scheduledStartAt ? new Date(data.scheduledStartAt) : null,
        scheduledEndAt: data.scheduledEndAt ? new Date(data.scheduledEndAt) : null,
        coordinatorName: data.coordinatorName,
        driverType: data.driverType,
        branchCode: data.branchCode,
        sourceVehicleId,
        replacementVehicleId,
        createdByUserId: user.userId,
      },
    });

    // Log event if vehicle is linked
    if (sourceVehicleId) {
      await db.vehicleEvent.create({
        data: {
          vehicleId: sourceVehicleId,
          jobId: job.id,
          actorUserId: user.userId,
          eventType: 'JOB_CREATED',
          eventSummary: `Job created: ${data.title}`,
        },
      });
    }

    pushJobCreated({ id: job.id, title: data.title, jobType: data.jobType });

    return NextResponse.json({ success: true, data: job }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to create job' }, { status: 500 });
  }
}
