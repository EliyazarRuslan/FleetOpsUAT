import { NextRequest, NextResponse } from 'next/server';
import { resolveSgDateParam, sgDayRange, fmtIsoDayLabel } from '@/lib/sgTime';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { TRAFFIC_VIEW_ROLES } from './access';
import { db } from '@/server/db';
import { trafficJobTime } from '@/server/traffic/jobTime';
import { groupByDriver, personKey } from '@/server/traffic/driverGroups';

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'traffic', { legacyRoles: TRAFFIC_VIEW_ROLES });

    const url = new URL(request.url);
    const dateStr = url.searchParams.get('date');

    // The day window is Singapore's calendar day, not the server's — a
    // UTC-hosted process would otherwise bucket 00:00–08:00 SGT into yesterday.
    const dateIso = resolveSgDateParam(dateStr);
    const { start: dayStart, end: dayEnd } = sgDayRange(dateIso);

    // Get today's jobs grouped by coordinator
    const jobs = await db.job.findMany({
      where: {
        scheduledStartAt: { gte: dayStart, lt: dayEnd },
      },
      orderBy: { scheduledStartAt: 'asc' },
      include: {
        sourceVehicle: { select: { vehicleNumber: true, model: true } },
        replacementVehicle: { select: { vehicleNumber: true } },
      },
    });

    // Group by PIC — case/spacing variants of one name are one driver.
    const { drivers: driverGroups, unassigned } = groupByDriver(jobs);

    // Incentives earned today per driver
    const todayIncentives = await db.incentive.groupBy({
      by: ['driverName'],
      where: { earnedAt: { gte: dayStart, lt: dayEnd } },
      _sum: { amount: true },
      _count: { id: true },
    });
    // amount is DECIMAL(12,2) — Prisma returns Decimal; coerce for the JSON payload.
    // Keyed like the driver groups, summing spelling variants of one name.
    const incentiveMap = new Map<string, number>();
    for (const i of todayIncentives) {
      const key = personKey(i.driverName);
      incentiveMap.set(key, Math.round(((incentiveMap.get(key) ?? 0) + Number(i._sum.amount ?? 0)) * 100) / 100);
    }

    const drivers = driverGroups
      .map(({ name, key, jobs: driverJobs }) => ({
        name,
        totalJobs: driverJobs.length,
        completed: driverJobs.filter((j) => j.status === 'COMPLETED').length,
        inProgress: driverJobs.filter((j) => j.status === 'IN_PROGRESS').length,
        pending: driverJobs.filter((j) => j.status === 'PENDING').length,
        incentiveEarned: incentiveMap.get(key) ?? 0,
        jobs: driverJobs.map((j) => ({
          id: j.id,
          title: j.title,
          jobType: j.jobType,
          status: j.status,
          priority: j.priority,
          time: trafficJobTime(j.scheduledStartAt),
          vehicle: j.sourceVehicle?.vehicleNumber ?? '-',
          replacement: j.replacementVehicle?.vehicleNumber ?? null,
          driverType: j.driverType,
          branchCode: j.branchCode,
        })),
      }))
      .sort((a, b) => b.totalJobs - a.totalJobs);

    return NextResponse.json({
      success: true,
      data: {
        date: dateIso,
        dateLabel: fmtIsoDayLabel(dateIso, { weekday: 'long', day: 'numeric', month: 'long' }),
        drivers,
        unassigned: unassigned.map((j) => ({
          id: j.id,
          title: j.title,
          jobType: j.jobType,
          status: j.status,
          vehicle: j.sourceVehicle?.vehicleNumber ?? '-',
        })),
        summary: {
          totalJobs: jobs.length,
          totalDrivers: driverGroups.length,
          unassignedCount: unassigned.length,
          completedCount: jobs.filter((j) => j.status === 'COMPLETED').length,
        },
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to load traffic data' }, { status: 500 });
  }
}
