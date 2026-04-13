import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/server/db';
import { getReadPool } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const vehicleType = url.searchParams.get('type') ?? '';
    const search = url.searchParams.get('q') ?? '';
    const dateFrom = url.searchParams.get('from');
    const dateTo = url.searchParams.get('to');
    const limit = Math.min(100, parseInt(url.searchParams.get('limit') ?? '50'));

    // Get vehicles currently AVAILABLE (no active non-available status)
    const nonAvailableVehicleIds = await db.vehicleStatus.findMany({
      where: {
        isCurrent: true,
        code: { notIn: ['AVAILABLE'] },
      },
      select: { vehicleId: true },
      distinct: ['vehicleId'],
    });

    const blockedIds = new Set(nonAvailableVehicleIds.map((v) => v.vehicleId));

    // Get vehicles with existing bookings in the date range (from GBCR Platform)
    let bookedAssets = new Set<string>();
    if (dateFrom && dateTo) {
      try {
        const pool = await getReadPool();
        const result = await pool.request()
          .input('from', dateFrom)
          .input('to', dateTo)
          .query(`
            SELECT DISTINCT assetnum FROM bookings
            WHERE status IN ('CONFIRMED', 'PENDING')
              AND start_date < @to AND end_date > @from
          `);
        bookedAssets = new Set(result.recordset.map((r: { assetnum: string }) => r.assetnum.toUpperCase()));
      } catch {
        // GBCR bookings table may not be accessible — continue without
      }
    }

    // Build vehicle query
    const where: Record<string, unknown> = {};
    if (vehicleType) where.vehicleType = vehicleType;
    if (search) {
      where.OR = [
        { vehicleNumber: { contains: search } },
        { model: { contains: search } },
        { cceOwner: { contains: search } },
      ];
    }

    const vehicles = await db.vehicle.findMany({
      where,
      orderBy: { vehicleNumber: 'asc' },
      take: 500, // fetch more, filter in memory
      select: {
        id: true,
        vehicleNumber: true,
        model: true,
        vehicleType: true,
        vehicleClass: true,
        location: true,
        cceOwner: true,
        workshopPreference: true,
      },
    });

    // Filter to available vehicles
    const available = vehicles
      .filter((v) => !blockedIds.has(v.id))
      .filter((v) => !bookedAssets.has(v.vehicleNumber))
      .slice(0, limit);

    // Summary by type
    const allAvailable = vehicles.filter((v) => !blockedIds.has(v.id) && !bookedAssets.has(v.vehicleNumber));
    const byType: Record<string, number> = {};
    for (const v of allAvailable) {
      const t = v.vehicleType ?? 'Unknown';
      byType[t] = (byType[t] ?? 0) + 1;
    }

    return NextResponse.json({
      success: true,
      data: available,
      summary: {
        totalAvailable: allAvailable.length,
        totalBlocked: blockedIds.size,
        totalBooked: bookedAssets.size,
        byType,
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to check availability' }, { status: 500 });
  }
}
