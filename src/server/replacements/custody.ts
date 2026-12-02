// Vehicle custody trail — who physically drove a vehicle, when.
//
// A custody row spans one hand-carry leg: out_at set when the CCR taps
// "Drive Out" on the mobile job, in_at when they tap "Returned HQ". The
// open row (in_at IS NULL) is the live custody; history answers summons
// lookups ("who drove SMU2422M at 14:32?").

import type { ConnectionPool } from 'mssql';
import { sql } from '@/lib/db';

export interface OpenCustodyParams {
  vehicleNo: string;
  driverName: string;
  /** MobileUser.id (cuid string). */
  mobileUserId?: string | null;
  jobId?: string | null;
  /** REPLACEMENT_DELIVERY (default) | RETURN_HQ | BACK_TO_BACK | other future legs. */
  purpose?: string;
}

export interface CustodyRow {
  id: number;
  vehicleNo: string;
  driverName: string;
  mobileUserId: string | null;
  jobId: string | null;
  purpose: string;
  outAt: string;
  inAt: string | null;
  notes: string | null;
}

/** Open a custody leg. Idempotent per (vehicle, job, open) — tapping Drive
 *  Out twice returns the existing open row instead of stacking legs. */
export async function openCustody(
  pool: Pick<ConnectionPool, 'request'>,
  p: OpenCustodyParams,
): Promise<{ id: number; existing: boolean }> {
  const vehicleNo = p.vehicleNo.trim().toUpperCase();
  const existing = await pool.request()
    .input('veh', sql.NVarChar(20), vehicleNo)
    .input('job', sql.VarChar(100), p.jobId ?? null)
    .query(`
      SELECT TOP 1 id FROM fc_vehicle_custody
      WHERE vehicle_no = @veh AND in_at IS NULL
        AND ((@job IS NULL AND job_id IS NULL) OR job_id = @job)
      ORDER BY out_at DESC
    `);
  if (existing.recordset[0]) return { id: existing.recordset[0].id, existing: true };

  const inserted = await pool.request()
    .input('veh', sql.NVarChar(20), vehicleNo)
    .input('driver', sql.NVarChar(255), p.driverName.trim().slice(0, 255))
    .input('uid', sql.NVarChar(100), p.mobileUserId ?? null)
    .input('job', sql.VarChar(100), p.jobId ?? null)
    .input('purpose', sql.NVarChar(30), (p.purpose ?? 'REPLACEMENT_DELIVERY').slice(0, 30))
    .query(`
      INSERT INTO fc_vehicle_custody (vehicle_no, driver_name, mobile_user_id, job_id, purpose)
      OUTPUT INSERTED.id
      VALUES (@veh, @driver, @uid, @job, @purpose)
    `);
  return { id: inserted.recordset[0].id, existing: false };
}

/** Close the open custody leg(s) for a vehicle (optionally scoped to a job).
 *  Returns the number of rows closed (0 = nothing was open). A pool or a
 *  caller's transaction (Back-To-Back close / chain). */
export async function closeCustody(
  pool: Pick<ConnectionPool, 'request'>,
  p: { vehicleNo: string; jobId?: string | null; notes?: string | null },
): Promise<number> {
  const res = await pool.request()
    .input('veh', sql.NVarChar(20), p.vehicleNo.trim().toUpperCase())
    .input('job', sql.VarChar(100), p.jobId ?? null)
    .input('notes', sql.NVarChar(500), p.notes ?? null)
    .query(`
      UPDATE fc_vehicle_custody
      SET in_at = GETDATE(),
          notes = COALESCE(@notes, notes)
      WHERE vehicle_no = @veh AND in_at IS NULL
        AND (@job IS NULL OR job_id = @job)
    `);
  return res.rowsAffected[0] ?? 0;
}

function mapRow(r: Record<string, unknown>): CustodyRow {
  return {
    id: Number(r.id),
    vehicleNo: String(r.vehicle_no),
    driverName: String(r.driver_name),
    mobileUserId: r.mobile_user_id == null ? null : String(r.mobile_user_id),
    jobId: r.job_id == null ? null : String(r.job_id),
    purpose: String(r.purpose),
    outAt: String(r.out_at),
    inAt: r.in_at == null ? null : String(r.in_at),
    notes: r.notes == null ? null : String(r.notes),
  };
}

/** Custody legs for a vehicle, newest first. When `at` is given, only legs
 *  covering that instant (out_at <= at AND (in_at IS NULL OR in_at >= at)). */
export async function listCustody(
  pool: ConnectionPool,
  p: { vehicleNo: string; at?: string | null; limit?: number },
): Promise<CustodyRow[]> {
  const req = pool.request().input('veh', sql.NVarChar(20), p.vehicleNo.trim().toUpperCase());
  let where = 'vehicle_no = @veh';
  if (p.at) {
    req.input('at', sql.DateTime2, new Date(p.at));
    where += ' AND out_at <= @at AND (in_at IS NULL OR in_at >= @at)';
  }
  const res = await req.query(`
    SELECT TOP ${Math.min(Math.max(p.limit ?? 50, 1), 200)} *
    FROM fc_vehicle_custody
    WHERE ${where}
    ORDER BY out_at DESC
  `);
  return res.recordset.map(mapRow);
}

/** Open custody state for a job's replacement leg — drives mobile button state. */
export async function custodyStateForJob(
  pool: ConnectionPool,
  jobId: string,
  vehicleNo: string | null,
): Promise<'NONE' | 'OUT' | 'RETURNED'> {
  if (!vehicleNo?.trim()) return 'NONE';
  const res = await pool.request()
    .input('veh', sql.NVarChar(20), vehicleNo.trim().toUpperCase())
    .input('job', sql.VarChar(100), jobId)
    .query(`
      SELECT TOP 1 in_at FROM fc_vehicle_custody
      WHERE vehicle_no = @veh AND job_id = @job
      ORDER BY out_at DESC
    `);
  const row = res.recordset[0];
  if (!row) return 'NONE';
  return row.in_at == null ? 'OUT' : 'RETURNED';
}
