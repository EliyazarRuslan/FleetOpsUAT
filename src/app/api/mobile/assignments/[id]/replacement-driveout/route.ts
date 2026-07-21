import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import { openCustody } from '@/server/replacements/custody';

/**
 * POST /api/mobile/assignments/[id]/replacement-driveout
 *
 * The CCR taps "Drive Out" on the mobile job to hand-carry the assigned
 * replacement vehicle to the customer. Opens a custody leg (out_at set) so the
 * trail records who physically drove the vehicle and when. Idempotent — a
 * second tap returns the existing open leg instead of stacking a new one.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;

    const pool = await getPool();
    const jobResult = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query<{ replacement_vehicle: string | null }>(
        `SELECT replacement_vehicle FROM fc_detailing_jobs WHERE id = @id`,
      );

    const job = jobResult.recordset[0];
    if (!job) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    const replacementVehicle = job.replacement_vehicle?.trim();
    if (!replacementVehicle) {
      return NextResponse.json(
        { success: false, error: 'No replacement vehicle on this job' },
        { status: 400 },
      );
    }

    const { existing } = await openCustody(pool, {
      vehicleNo: replacementVehicle,
      driverName: mobileUser.fullName,
      mobileUserId: mobileUser.id,
      jobId: id,
      purpose: 'REPLACEMENT_DELIVERY',
    });

    return NextResponse.json({ success: true, data: { custodyState: 'OUT', existing } });
  } catch (error) {
    console.error('[mobile replacement-driveout] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to record drive-out' },
      { status: 500 },
    );
  }
}
