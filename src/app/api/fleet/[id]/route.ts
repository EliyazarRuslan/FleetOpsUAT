import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/server/db';
import { getAllowedTransitions } from '@/server/status/transitions';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { id } = await params;

    const vehicle = await db.vehicle.findUnique({
      where: { id },
      include: {
        override: true,
        statuses: {
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
        breakdownCases: {
          where: { status: 'OPEN' },
          take: 5,
          orderBy: { reportedAt: 'desc' },
        },
        sourceAssignments: {
          where: { status: { in: ['PLANNED', 'ACTIVE'] } },
          take: 5,
          include: {
            replacementVehicle: { select: { vehicleNumber: true, model: true } },
          },
        },
        replacementAssignments: {
          where: { status: { in: ['PLANNED', 'ACTIVE'] } },
          take: 5,
          include: {
            sourceVehicle: { select: { vehicleNumber: true, model: true } },
          },
        },
        servicing: {
          orderBy: { nextServiceDate: 'asc' },
          take: 5,
        },
        vehicleEvents: {
          orderBy: { occurredAt: 'desc' },
          take: 20,
          include: {
            actorUser: { select: { fullName: true } },
          },
        },
      },
    });

    if (!vehicle) {
      return NextResponse.json({ success: false, error: 'Vehicle not found' }, { status: 404 });
    }

    const currentStatus = vehicle.statuses.find((s) => s.isCurrent);
    const allowedTransitions = currentStatus
      ? getAllowedTransitions(currentStatus.code)
      : getAllowedTransitions('AVAILABLE');

    // Compute days out
    let daysOut: number | null = null;
    if (currentStatus?.dateOut && currentStatus.code !== 'AVAILABLE') {
      daysOut = Math.floor((Date.now() - currentStatus.dateOut.getTime()) / 86_400_000);
    }

    return NextResponse.json({
      success: true,
      data: {
        ...vehicle,
        currentStatus: currentStatus ?? null,
        allowedTransitions,
        daysOut,
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load vehicle' }, { status: 500 });
  }
}
