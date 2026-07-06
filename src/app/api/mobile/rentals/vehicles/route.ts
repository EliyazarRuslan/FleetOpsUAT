import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { isOpenRentalDetailingJob } from '@/lib/openRental';
import { getVehiclesWithClosedOpenRentalHandoff, repairStaleOpenRentalClose } from '@/server/closeRental';
import type { OpenRentalVehicle } from '@/lib/mobile/types';

export type { OpenRentalVehicle };

interface JobRow {
  id: string;
  vehicle_number: string | null;
  vehicle_model: string | null;
  replacement_vehicle: string | null;
  replacement_vehicle_model: string | null;
  detail_id: string | null;
  job_type: string | null;
  job_scope: string | null;
  time_slot: string | null;
  username: string | null;
}

function mapJobToVehicles(row: JobRow, detailNo: string | null): OpenRentalVehicle[] {
  const vehicles: OpenRentalVehicle[] = [];
  const primary = (row.vehicle_number ?? '').trim();
  if (primary) {
    vehicles.push({
      vehicleNumber: primary,
      vehicleModel: row.vehicle_model,
      role: 'primary',
      jobId: row.id,
      detailNo,
      customerName: row.username,
    });
  }
  const replacement = (row.replacement_vehicle ?? '').trim();
  if (replacement && replacement !== primary) {
    vehicles.push({
      vehicleNumber: replacement,
      vehicleModel: row.replacement_vehicle_model,
      role: 'replacement',
      jobId: row.id,
      detailNo,
      customerName: row.username,
    });
  }
  return vehicles;
}

/** Open Rental vehicles assigned to the caller (optional single-job filter). */
export async function GET(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const jobId = request.nextUrl.searchParams.get('jobId')?.trim() || null;
    const isAdmin = mobileUser.role === 'super_admin' || mobileUser.role === 'branch_manager';

    let detailingIds: string[] | null = null;
    if (!isAdmin) {
      const dispatches = await db.mobileDispatch.findMany({
        where: {
          mobileUserId: mobileUser.id,
          status: { notIn: ['CANCELLED', 'COMPLETED'] },
          caseType: 'DETAILING',
        },
        select: { caseId: true },
      });
      detailingIds = dispatches.map((d) => d.caseId);
      if (detailingIds.length === 0) {
        return NextResponse.json({ success: true, data: [] });
      }
    }

    const pool = await getReadPool();
    const req = pool.request();
    let filter = '';
    if (jobId) {
      req.input('jobId', sql.NVarChar(100), jobId);
      filter += ' AND j.id = @jobId';
    }
    if (detailingIds !== null) {
      if (detailingIds.length === 0) {
        return NextResponse.json({ success: true, data: [] });
      }
      const params = detailingIds.map((id, i) => {
        const p = `oid${i}`;
        req.input(p, sql.NVarChar(100), id);
        return `@${p}`;
      });
      filter += ` AND j.id IN (${params.join(', ')})`;
    }

    const result = await req.query<JobRow>(`
      SELECT
        j.id, j.vehicle_number, j.vehicle_model, j.replacement_vehicle,
        j.replacement_vehicle_model, j.detail_id, j.job_type, j.job_scope,
        j.time_slot, j.username
      FROM fc_detailing_jobs j
      WHERE (j.status IS NULL OR j.status <> 'COMPLETED')${filter}
      ORDER BY j.job_date DESC
    `);

    const openJobs = result.recordset.filter((row) =>
      isOpenRentalDetailingJob({
        purposeOfDetail: row.job_type,
        jobScope: row.job_scope,
        timeSlot: row.time_slot,
      }),
    );

    if (openJobs.length === 0) {
      return NextResponse.json({ success: true, data: [] });
    }

    const refReq = pool.request();
    const refParams = openJobs.map((row, i) => {
      refReq.input(`rid${i}`, sql.NVarChar(100), row.id);
      return `@rid${i}`;
    });
    const refResult = await refReq.query<{ job_id: string; job_ref: string }>(`
      SELECT job_id, MAX(job_ref) AS job_ref
      FROM fc_runner_tokens
      WHERE job_id IN (${refParams.join(', ')})
      GROUP BY job_id
    `);
    const refMap = new Map(refResult.recordset.map((r) => [r.job_id, r.job_ref]));

    const allVehicleNumbers = openJobs.flatMap((row) => {
      const nums: string[] = [];
      const primary = (row.vehicle_number ?? '').trim();
      if (primary) nums.push(primary);
      const replacement = (row.replacement_vehicle ?? '').trim();
      if (replacement && replacement !== primary) nums.push(replacement);
      return nums;
    });
    const closedHandoffVehicles = await getVehiclesWithClosedOpenRentalHandoff(allVehicleNumbers);
    if (closedHandoffVehicles.size > 0) {
      for (const vn of closedHandoffVehicles) {
        void repairStaleOpenRentalClose(vn).catch(() => {});
      }
    }

    const vehicles = openJobs.flatMap((row) => {
      const detailNo = (row.detail_id ?? refMap.get(row.id) ?? null)?.trim() || null;
      return mapJobToVehicles(row, detailNo).filter(
        (v) => !closedHandoffVehicles.has(v.vehicleNumber.toUpperCase()),
      );
    });

    return NextResponse.json({ success: true, data: vehicles });
  } catch (error) {
    console.error('[mobile rentals vehicles]', error);
    return NextResponse.json({ success: false, error: 'Failed to load vehicles' }, { status: 500 });
  }
}
