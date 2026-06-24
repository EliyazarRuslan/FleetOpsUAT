import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getDb } from '@/server/db';

/**
 * GET /api/fleet/[vehicle]/workshop-history
 *
 * Full workshop history for one vehicle — every workshop_jobs row (a vehicle
 * can visit multiple workshops over its life), newest first.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ vehicle: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { vehicle } = await params;
    const vehicleNumber = decodeURIComponent(vehicle).trim().toUpperCase();

    const db = getDb();
    const v = await db.vehicle.findUnique({
      where: { vehicleNumber },
      select: { id: true },
    });
    if (!v) return NextResponse.json({ success: true, data: [] });

    const jobs = await db.workshopJob.findMany({
      where: { vehicleId: v.id },
      orderBy: { checkedInAt: 'desc' },
      select: {
        id: true,
        workshopName: true,
        workOrderNumber: true,
        repairType: true,
        status: true,
        quotationAmount: true,
        quotationStatus: true,
        estimatedReadyAt: true,
        checkedInAt: true,
        completedAt: true,
        mileageIn: true,
        mileageOut: true,
      },
    });

    return NextResponse.json({
      success: true,
      data: jobs.map((j) => ({
        id: j.id,
        workshopName: j.workshopName,
        workOrderNumber: j.workOrderNumber,
        repairType: j.repairType,
        status: j.status,
        quotationAmount: j.quotationAmount,
        quotationStatus: j.quotationStatus,
        estimatedReadyAt: j.estimatedReadyAt?.toISOString() ?? null,
        checkedInAt: j.checkedInAt.toISOString(),
        completedAt: j.completedAt?.toISOString() ?? null,
        mileageIn: j.mileageIn,
        mileageOut: j.mileageOut,
      })),
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workshop-history]', error);
    return NextResponse.json({ success: false, error: 'Failed to load workshop history' }, { status: 500 });
  }
}
