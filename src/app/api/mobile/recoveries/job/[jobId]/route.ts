import { NextRequest, NextResponse } from 'next/server';
import { getReadPool } from '@/lib/db';
import { sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import {
  mobileDetailingColumns,
  VEHICLE_FLEET_JOIN,
  CUSTODY_APPLY,
  mapDetailingRow,
} from '@/server/mobile/detailingCard';
import { attachBackToBack } from '@/server/backToBack/cardLinks';

/**
 * GET /api/mobile/recoveries/job/[jobId]
 *
 * The Recoveries Form's direct job loader. Recovery-lane planner jobs
 * (time_slot = 'BREAKDOWN') are a shared pool — any SRT may open the form on
 * any open recovery — but /api/mobile/assignments only serves dispatch-scoped
 * cards, so a pool job the caller wasn't dispatched used to open a BLANK form.
 * This endpoint serves the exact same DetailingCard DTO for one recovery-lane
 * job, mapped for the caller.
 *
 * Deliberately restricted to the BREAKDOWN slot: regular detailing jobs stay
 * dispatch-scoped through the assignments feed.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    const { jobId } = await params;
    if (!jobId || jobId.length > 100) {
      return NextResponse.json({ success: false, error: 'Invalid job id' }, { status: 400 });
    }

    const pool = await getReadPool();
    const req = pool.request();
    req.input('jobId', sql.NVarChar(100), jobId);
    const result = await req.query(
      `SELECT TOP 1 ${await mobileDetailingColumns()}
       FROM fc_detailing_jobs j
       LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = j.replacement_vehicle
         ${VEHICLE_FLEET_JOIN}
       ${CUSTODY_APPLY}
       WHERE j.id = @jobId AND j.time_slot = 'BREAKDOWN'`,
    );
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    if (!row) {
      return NextResponse.json({ success: false, error: 'Recovery job not found' }, { status: 404 });
    }

    // Back-To-Back facts (feature switch + source / B job links); never fails the load.
    const [card] = await attachBackToBack(pool, [mapDetailingRow(row, mobileUser.fullName, mobileUser.email)]);
    return NextResponse.json(
      { success: true, data: card },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('[mobile/recoveries/job]', error);
    return NextResponse.json({ success: false, error: 'Failed to load recovery job' }, { status: 500 });
  }
}
