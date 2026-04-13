import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/server/db';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const [
      totalVehicles,
      vehiclesByType,
      jobsByType,
      jobsByStatus,
      statusBreakdown,
      recentEvents,
    ] = await Promise.all([
      db.vehicle.count(),

      db.vehicle.groupBy({
        by: ['vehicleType'],
        _count: { id: true },
        orderBy: { _count: { id: 'desc' } },
      }),

      db.job.groupBy({
        by: ['jobType'],
        _count: { id: true },
        orderBy: { _count: { id: 'desc' } },
      }),

      db.job.groupBy({
        by: ['status'],
        _count: { id: true },
      }),

      db.vehicleStatus.groupBy({
        by: ['code'],
        where: { isCurrent: true },
        _count: { id: true },
        orderBy: { _count: { id: 'desc' } },
      }),

      db.vehicleEvent.count(),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        totalVehicles,
        vehiclesByType: vehiclesByType.map((v) => ({ type: v.vehicleType ?? 'Unknown', count: v._count.id })),
        jobsByType: jobsByType.map((j) => ({ type: j.jobType, count: j._count.id })),
        jobsByStatus: jobsByStatus.map((j) => ({ status: j.status, count: j._count.id })),
        statusBreakdown: statusBreakdown.map((s) => ({ code: s.code, count: s._count.id })),
        totalEvents: recentEvents,
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load analytics' }, { status: 500 });
  }
}
