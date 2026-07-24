import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getDb } from '@/server/db';

/**
 * GET /api/fleet/[id]/workshop-history
 *
 * Full workshop history for one vehicle — every workshop_jobs row (a vehicle
 * can visit multiple workshops over its life), newest first. The `[id]` segment
 * carries the vehicle NUMBER (matches the sibling /api/fleet/[id] slug name;
 * Next forbids differing slug names at the same path position).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { id } = await params;
    const vehicleNumber = decodeURIComponent(id).trim().toUpperCase();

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
        // DECIMAL(12,2) — coerce so the JSON payload stays a number, not a Decimal string.
        quotationAmount: j.quotationAmount == null ? null : Number(j.quotationAmount),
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
