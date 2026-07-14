import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/server/db';
import { computeServicingAlertLevel } from '@/server/servicing/alertLevel';
import type { AlertLevel } from '@/server/servicing/alertLevel';

// Static Prisma filter — vehicles with a scheduled next service.
const where = { nextServiceDate: { not: null } } as const;

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const levelFilter = url.searchParams.get('level') as AlertLevel | null;
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1'));
    const limit = Math.min(100, parseInt(url.searchParams.get('limit') ?? '50'));
    const skip = (page - 1) * limit;

    const records = await db.vehicleServicing.findMany({
      where,
      include: {
        vehicle: {
          select: {
            id: true,
            vehicleNumber: true,
            model: true,
            vehicleType: true,
            cceOwner: true,
          },
        },
      },
      orderBy: { nextServiceDate: 'asc' },
    });

    const now = new Date();
    const withAlerts = records.reduce<{
      id: string; vehicleId: string; vehicleNumber: string; model: string;
      vehicleType: string | null; cceOwner: string | null; intervalMonths: number | null;
      intervalKm: number | null; lastServiceDate: string | null; lastServiceKm: number | null;
      nextServiceDate: string; nextServiceKm: number | null; workshopName: string | null;
      alert: ReturnType<typeof computeServicingAlertLevel>;
    }[]>((acc, r) => {
      if (!r.nextServiceDate) return acc;
      const alert = computeServicingAlertLevel(r.nextServiceDate!, now);
      acc.push({
        id: r.id,
        vehicleId: r.vehicleId,
        vehicleNumber: r.vehicle.vehicleNumber,
        model: r.vehicle.model,
        vehicleType: r.vehicle.vehicleType,
        cceOwner: r.vehicle.cceOwner,
        intervalMonths: r.intervalMonths,
        intervalKm: r.intervalKm,
        lastServiceDate: r.lastServiceDate?.toISOString() ?? null,
        lastServiceKm: r.lastServiceKm,
        nextServiceDate: r.nextServiceDate!.toISOString(),
        nextServiceKm: r.nextServiceKm,
        workshopName: r.workshopName,
        alert,
      });
      return acc;
    }, []);

    // Apply level filter after computation
    const filtered = levelFilter
      ? withAlerts.filter((r) => r.alert.level === levelFilter)
      : withAlerts;

    const total = filtered.length;
    const paged = filtered.slice(skip, skip + limit);

    // Summary counts
    const summary = {
      NOT_DUE: withAlerts.filter((r) => r.alert.level === 'NOT_DUE').length,
      DUE_SOON: withAlerts.filter((r) => r.alert.level === 'DUE_SOON').length,
      SERVICING_DUE: withAlerts.filter((r) => r.alert.level === 'SERVICING_DUE').length,
      OVERDUE: withAlerts.filter((r) => r.alert.level === 'OVERDUE').length,
    };

    return NextResponse.json({
      success: true,
      data: paged,
      summary,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load servicing data' }, { status: 500 });
  }
}
