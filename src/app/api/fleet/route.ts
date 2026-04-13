import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/server/db';
import { computeServicingAlertLevel } from '@/server/servicing/alertLevel';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const url = new URL(request.url);
    const search = url.searchParams.get('q')?.trim() ?? '';
    const vehicleType = url.searchParams.get('type') ?? '';
    const cceOwner = url.searchParams.get('cce') ?? '';
    const workshop = url.searchParams.get('workshop') ?? '';
    const statusFilter = url.searchParams.get('status') ?? '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1'));
    const limit = Math.min(100, Math.max(10, parseInt(url.searchParams.get('limit') ?? '50')));
    const skip = (page - 1) * limit;

    // Build where clause
    const where: Record<string, unknown> = {};

    if (search) {
      where.OR = [
        { vehicleNumber: { contains: search } },
        { model: { contains: search } },
        { cceOwner: { contains: search } },
        { location: { contains: search } },
      ];
    }
    if (vehicleType) where.vehicleType = vehicleType;
    if (cceOwner) where.cceOwner = { contains: cceOwner };
    if (workshop) where.workshopPreference = { contains: workshop };

    // Status filter — filter vehicles by their current status code
    if (statusFilter) {
      where.statuses = {
        some: { isCurrent: true, code: statusFilter },
      };
    }

    const [vehicles, total] = await Promise.all([
      db.vehicle.findMany({
        where,
        orderBy: { vehicleNumber: 'asc' },
        skip,
        take: limit,
        include: {
          override: {
            select: {
              location: true,
              cceOwner: true,
              backupOwner: true,
              workshopPreference: true,
              notes: true,
            },
          },
          statuses: {
            where: { isCurrent: true },
            take: 1,
            select: {
              code: true,
              source: true,
              dateOut: true,
              dateReadyToReturn: true,
              workshopName: true,
              notes: true,
            },
          },
          servicing: {
            where: { nextServiceDate: { not: null } },
            take: 1,
            orderBy: { nextServiceDate: 'asc' },
            select: {
              nextServiceDate: true,
            },
          },
        },
      }),
      db.vehicle.count({ where }),
    ]);

    const now = Date.now();
    const data = vehicles.map((v) => {
      const status = v.statuses[0] ?? null;
      let daysOut: number | null = null;
      if (status?.dateOut && status.code !== 'AVAILABLE') {
        daysOut = Math.floor((now - status.dateOut.getTime()) / 86_400_000);
      }

      const ovr = v.override;

      return {
        id: v.id,
        vehicleNumber: v.vehicleNumber,
        model: v.model,
        vehicleType: v.vehicleType,
        vehicleClass: v.vehicleClass,
        location: ovr?.location ?? v.location,
        workshopPreference: ovr?.workshopPreference ?? v.workshopPreference,
        cceOwner: ovr?.cceOwner ?? v.cceOwner,
        backupOwner: ovr?.backupOwner ?? v.backupOwner,
        currentStatus: status?.code ?? null,
        statusSource: status?.source ?? null,
        dateOut: status?.dateOut?.toISOString() ?? null,
        dateReadyToReturn: status?.dateReadyToReturn?.toISOString() ?? null,
        workshopName: status?.workshopName ?? null,
        statusNotes: status?.notes ?? null,
        daysOut,
        servicingAlert: v.servicing[0]?.nextServiceDate
          ? computeServicingAlertLevel(v.servicing[0].nextServiceDate, new Date(now)).level
          : null,
        servicingDays: v.servicing[0]?.nextServiceDate
          ? Math.floor((v.servicing[0].nextServiceDate.getTime() - now) / 86_400_000)
          : null,
      };
    });

    return NextResponse.json({
      success: true,
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load fleet data' }, { status: 500 });
  }
}
