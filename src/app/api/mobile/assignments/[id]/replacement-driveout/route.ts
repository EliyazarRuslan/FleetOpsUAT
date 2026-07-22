import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import { openCustody } from '@/server/replacements/custody';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';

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

    // Drive Out = the vehicle actually leaves HQ: flip the registers from
    // 'Reserved For Replacement' (set at assign) to 'Replacement' and cascade
    // the canonical store RESERVED → REPLACEMENT_OUT. Best-effort — the
    // custody leg above is the must-succeed core.
    try {
      const rv = replacementVehicle.toUpperCase();
      await pool.request()
        .input('rv', sql.NVarChar(50), rv)
        .query(`UPDATE fc_replacement_pool SET status = 'Replacement', updated_at = GETDATE() WHERE UPPER(LTRIM(RTRIM(vehicle))) = @rv AND status = 'Reserved For Replacement'`);
      await pool.request()
        .input('rv', sql.NVarChar(50), rv)
        .query(`UPDATE fc_vehicle_availability SET status = 'Replacement', updated_at = SYSUTCDATETIME() WHERE UPPER(LTRIM(RTRIM(vehicle_no))) = @rv AND status = 'Reserved For Replacement'`);
      const vehicle = await db.vehicle.findUnique({
        where: { vehicleNumber: rv },
        select: { id: true },
      });
      // changeVehicleStatus needs a web users.id actor — resolve it from the
      // mobile account's email; skip the canonical cascade when unlinked.
      const webUser = await pool.request()
        .input('email', sql.NVarChar(255), mobileUser.email)
        .query<{ id: number }>('SELECT TOP 1 id FROM users WHERE LOWER(email) = LOWER(@email)');
      const actorUserId = webUser.recordset[0]?.id;
      if (vehicle && actorUserId != null) {
        await changeVehicleStatus({
          vehicleId: vehicle.id,
          newCode: 'REPLACEMENT_OUT',
          source: 'MOBILE_DRIVEOUT',
          actorUserId,
        });
      }
    } catch (statusErr) {
      console.error('[mobile replacement-driveout] status flip failed:', statusErr);
    }

    return NextResponse.json({ success: true, data: { custodyState: 'OUT', existing } });
  } catch (error) {
    console.error('[mobile replacement-driveout] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to record drive-out' },
      { status: 500 },
    );
  }
}
