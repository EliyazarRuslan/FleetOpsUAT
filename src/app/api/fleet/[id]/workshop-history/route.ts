import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getDb } from '@/server/db';
import { groupWorkshopVisits } from '@/server/workshop/workshopVisits';

/**
 * GET /api/fleet/[id]/workshop-history
 *
 * Workshop history for one vehicle, one entry per visit, newest first (a
 * vehicle can visit multiple workshops over its life). Rows left open by the
 * old per-edit sync are folded into the visit they belong to — see
 * groupWorkshopVisits; `rowIds` lists the rows behind each visit. The `[id]` segment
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
        jobId: true,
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
      data: groupWorkshopVisits(jobs).map((j) => ({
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
        rowIds: j.rowIds,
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
