import { NextRequest, NextResponse } from 'next/server';
import { laneRankMoveSet } from '@/server/detailing/laneOrder';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import { recordJobMove } from '@/server/detailing/carryForward';
import { releasePreviousCover } from '@/server/replacements/chain';

/**
 * POST /api/mobile/assignments/[id]/replacement-rejected
 *
 * The customer refuses the replacement vehicle mid-delivery. The CCR taps
 * "Rejected" on the mobile job:
 *   - the job returns to the Wait List and its replacement fields clear;
 *   - a REPL_REJECTED move-trail row records the hop for the Job Journey;
 *   - the driven cover is released to 'Pending QC' (it needs inspection).
 * Custody stays OPEN — the CCR still drives the vehicle back to HQ, and the
 * leg closes when they tap Returned HQ (replacement-return).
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
      .query<{
        replacement_vehicle: string | null;
        job_date: string | null;
        time_slot: string | null;
        status: string | null;
      }>(`
        SELECT replacement_vehicle,
               CONVERT(varchar(10), job_date, 23) AS job_date,
               time_slot, status
        FROM fc_detailing_jobs WHERE id = @id
      `);

    const job = jobResult.recordset[0];
    if (!job) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    const replacementVehicle = job.replacement_vehicle?.trim() ?? '';

    // Idempotency: already parked on the Wait List with no cover left — a
    // retried tap (flaky signal / double submit) is a no-op success.
    if (job.time_slot === 'WAITLIST' && !replacementVehicle) {
      return NextResponse.json({ success: true, data: { movedToWaitlist: true } });
    }

    if (!replacementVehicle) {
      return NextResponse.json(
        { success: false, error: 'No replacement vehicle on this job' },
        { status: 400 },
      );
    }

    const movedBy = mobileUser.fullName;
    const fromSlot = job.time_slot;
    const jobDate = job.job_date;

    // Core (must succeed): park the job back on the Wait List and clear the
    // cover so the CCE can re-assign a fresh replacement.
    // Parked at the bottom of the Wait List's unranked block.
    const rankSet = await laneRankMoveSet({ slot: "'WAITLIST'" });
    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        UPDATE fc_detailing_jobs
        SET time_slot = 'WAITLIST'${rankSet},
            replacement_vehicle = NULL,
            replacement_vehicle_model = NULL,
            rpl_veh_location = NULL,
            replacement_decision = 'NONE',
            updated_at = GETDATE()
        WHERE id = @id
      `);

    // Best-effort side effects — mirror assign-replacement: a failure here must
    // not undo the core Wait List move.
    try {
      if (jobDate) {
        await recordJobMove(pool, {
          jobId: id,
          fromDate: jobDate,
          fromSlot,
          toDate: jobDate,
          toSlot: 'WAITLIST',
          reason: 'REPL_REJECTED',
          movedBy,
        });
      }
      // The vehicle was driven — release it to QC before it re-enters service.
      await releasePreviousCover(pool, replacementVehicle, {
        releasedBy: movedBy,
        releasedStatus: 'Pending QC',
      });
    } catch (sideEffectErr) {
      console.error('[mobile replacement-rejected] side effect failed:', sideEffectErr);
    }

    // DATA CONSISTENCY: 'Pending QC' has no canonical vehicle_statuses mapping,
    // so we skip changeVehicleStatus (mirrors the unassign route).

    return NextResponse.json({ success: true, data: { movedToWaitlist: true } });
  } catch (error) {
    console.error('[mobile replacement-rejected] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to process rejection' },
      { status: 500 },
    );
  }
}
