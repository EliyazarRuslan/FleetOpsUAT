import { NextRequest, NextResponse } from 'next/server';
import { resolveSgDateParam, sgDayRange, fmtIsoDayLabel } from '@/lib/sgTime';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { TRAFFIC_VIEW_ROLES } from './access';
import { db } from '@/server/db';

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

    // Group by PIC
    const byPic: Record<string, typeof jobs> = {};
    const unassigned: typeof jobs = [];
    for (const j of jobs) {
      const pic = j.coordinatorName ?? null;
      if (!pic) {
        unassigned.push(j);
        continue;
      }
      if (!byPic[pic]) byPic[pic] = [];
      byPic[pic].push(j);
    }

    // Incentives earned today per driver
    const todayIncentives = await db.incentive.groupBy({
      by: ['driverName'],
      where: { earnedAt: { gte: dayStart, lt: dayEnd } },
      _sum: { amount: true },
      _count: { id: true },
    });
    const incentiveMap: Record<string, { earned: number; count: number }> = Object.fromEntries(
      // amount is DECIMAL(12,2) — Prisma returns Decimal; coerce for the JSON payload.
      todayIncentives.map((i) => [i.driverName, { earned: Number(i._sum.amount ?? 0), count: i._count.id }]),
    );

    const drivers = Object.entries(byPic)
      .map(([name, driverJobs]) => ({
        name,
        totalJobs: driverJobs.length,
        completed: driverJobs.filter((j) => j.status === 'COMPLETED').length,
        inProgress: driverJobs.filter((j) => j.status === 'IN_PROGRESS').length,
        pending: driverJobs.filter((j) => j.status === 'PENDING').length,
        incentiveEarned: incentiveMap[name]?.earned ?? 0,
        jobs: driverJobs.map((j) => ({
          id: j.id,
          title: j.title,
          jobType: j.jobType,
          status: j.status,
          priority: j.priority,
          time: j.scheduledStartAt?.toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', hour12: false }) ?? 'TBD',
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
          totalDrivers: Object.keys(byPic).length,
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
