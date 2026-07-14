import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/server/db';

/** Time slot boundaries matching Excel layout */
const TIME_SLOTS = [
  { id: 'slot-0930', label: '0930hrs to 1000hrs', startMin: 0, endMin: 630 },
  { id: 'slot-1130', label: '1130hrs - 1200hrs', startMin: 630, endMin: 750 },
  { id: 'slot-1330', label: '1330hrs - 1400hrs', startMin: 750, endMin: 1440 },
] as const;

function minuteOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

/** Structural row shape shared by the planner formatters (matches the Prisma include). */
interface PlannerJobRow {
  id: string;
  title: string;
  jobType: string;
  status: string;
  priority: string;
  driverType: string | null;
  coordinatorName: string | null;
  branchCode: string | null;
  externalReference: string | null;
  scheduledStartAt: Date | null;
  sourceVehicle: { vehicleType: string | null; vehicleNumber: string; model: string | null } | null;
  replacementVehicle: { vehicleNumber: string; model: string | null } | null;
}

const RETURN_JOB_TYPES = new Set(['CLOSE_RENTAL', 'QC_INSPECTION', 'COLLECTION']);

const isReturnJob = (j: PlannerJobRow) =>
  RETURN_JOB_TYPES.has(j.jobType) ||
  j.title.toLowerCase().includes('close') ||
  j.title.toLowerCase().includes('return');

// Format job for response
function formatJob(j: PlannerJobRow) {
  return {
    id: j.id,
    sn: 0, // will be set by index
    type: j.sourceVehicle?.vehicleType ?? null,
    pic: j.coordinatorName ?? null,
    vehicleNumber: j.sourceVehicle?.vehicleNumber ?? null,
    vehicleModel: j.sourceVehicle?.model ?? null,
    replacementVehicle: j.replacementVehicle?.vehicleNumber ?? null,
    replacementModel: j.replacementVehicle?.model ?? null,
    customer: j.branchCode ?? null,
    title: j.title,
    jobType: j.jobType,
    jobScope: j.title, // maps to Job Scope column
    status: j.status,
    priority: j.priority,
    driverType: j.driverType,
    time: j.scheduledStartAt
      ? j.scheduledStartAt.toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', hour12: false })
      : null,
    externalReference: j.externalReference,
  };
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const dateStr = url.searchParams.get('date');
    const picFilter = url.searchParams.get('pic');
    const search = url.searchParams.get('q')?.trim();

    const targetDate = dateStr ? new Date(dateStr) : new Date();
    const dayStart = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
    const dayEnd = new Date(dayStart.getTime() + 86_400_000);

    // Fetch all jobs for the day
    const allJobs = await db.job.findMany({
      where: {
        OR: [
          { scheduledStartAt: { gte: dayStart, lt: dayEnd } },
          { scheduledStartAt: null, createdAt: { gte: dayStart, lt: dayEnd } },
        ],
      },
      orderBy: { scheduledStartAt: 'asc' },
      include: {
        sourceVehicle: { select: { vehicleNumber: true, model: true, vehicleType: true } },
        replacementVehicle: { select: { vehicleNumber: true, model: true } },
      },
    });

    // Open breakdowns (any date — always shown)
    const openBreakdowns = await db.breakdownCase.findMany({
      where: { status: 'OPEN' },
      orderBy: { reportedAt: 'desc' },
      take: 20,
      include: {
        vehicle: { select: { vehicleNumber: true, model: true } },
      },
    });

    // Apply filters
    let jobs = allJobs;
    if (picFilter) {
      jobs = jobs.filter((j) => j.coordinatorName === picFilter);
    }
    if (search) {
      const q = search.toLowerCase();
      jobs = jobs.filter((j) =>
        j.title.toLowerCase().includes(q) ||
        j.sourceVehicle?.vehicleNumber.toLowerCase().includes(q) ||
        j.coordinatorName?.toLowerCase().includes(q) ||
        j.branchCode?.toLowerCase().includes(q) ||
        j.replacementVehicle?.vehicleNumber?.toLowerCase().includes(q)
      );
    }

    // Categorize jobs into slots

    const slotJobs: Record<string, typeof jobs> = {
      'slot-0930': [],
      'slot-1130': [],
      'slot-1330': [],
      'returns': [],
    };

    for (const j of jobs) {
      if (isReturnJob(j) && !j.scheduledStartAt) {
        slotJobs['returns'].push(j);
        continue;
      }

      if (!j.scheduledStartAt) {
        // Unscheduled non-return → put in earliest available slot
        slotJobs['slot-0930'].push(j);
        continue;
      }

      const min = minuteOfDay(j.scheduledStartAt);
      if (min < 630) slotJobs['slot-0930'].push(j);
      else if (min < 750) slotJobs['slot-1130'].push(j);
      else slotJobs['slot-1330'].push(j);
    }

    // Also check for return jobs WITH scheduled times
    for (const key of ['slot-0930', 'slot-1130', 'slot-1330']) {
      const returnMoves = slotJobs[key].filter(isReturnJob);
      for (const r of returnMoves) {
        slotJobs[key] = slotJobs[key].filter((j) => j.id !== r.id);
        slotJobs['returns'].push(r);
      }
    }

    // Build PIC summary
    const picMap: Record<string, number> = {};
    for (const j of allJobs) {
      const pic = j.coordinatorName ?? 'Unassigned';
      picMap[pic] = (picMap[pic] ?? 0) + 1;
    }
    const pics = Object.entries(picMap)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    // Status counts per slot
    function slotSummary(slotId: string) {
      const sj = slotJobs[slotId] ?? [];
      return {
        total: sj.length,
        pending: sj.filter((j) => j.status === 'PENDING').length,
        inProgress: sj.filter((j) => j.status === 'IN_PROGRESS').length,
        completed: sj.filter((j) => ['COMPLETED', 'PENDING_QC'].includes(j.status)).length,
      };
    }


    // Build sections
    const sections = [
      {
        id: 'slot-0930',
        label: '0930hrs to 1000hrs',
        variant: 'time',
        summary: slotSummary('slot-0930'),
        jobs: slotJobs['slot-0930'].map((j, i) => ({ ...formatJob(j), sn: i + 1 })),
      },
      {
        id: 'slot-1130',
        label: '1130hrs - 1200hrs',
        variant: 'time',
        summary: slotSummary('slot-1130'),
        jobs: slotJobs['slot-1130'].map((j, i) => ({ ...formatJob(j), sn: i + 1 })),
      },
      {
        id: 'slot-1330',
        label: '1330hrs - 1400hrs',
        variant: 'time',
        summary: slotSummary('slot-1330'),
        jobs: slotJobs['slot-1330'].map((j, i) => ({ ...formatJob(j), sn: i + 1 })),
      },
      {
        id: 'returns',
        label: 'To Return Vehicles Only',
        variant: 'returns',
        summary: slotSummary('returns'),
        jobs: slotJobs['returns'].map((j, i) => ({ ...formatJob(j), sn: i + 1 })),
      },
    ];

    return NextResponse.json({
      success: true,
      data: {
        date: dayStart.toISOString().slice(0, 10),
        dateLabel: dayStart.toLocaleDateString('en-SG', {
          weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
        }),
        totalJobs: allJobs.length,
        sections,
        breakdowns: openBreakdowns.map((b) => ({
          id: b.id,
          vehicleNumber: b.vehicle.vehicleNumber,
          summary: b.summary,
          severity: b.severity,
          towRequired: b.towRequired,
          location: b.location,
        })),
        pics,
        manpower: {
          projected: 14, // TODO: read from Manpower import
          actual: pics.length,
          names: pics.map((p) => p.name),
        },
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load daily planner' }, { status: 500 });
  }
}
