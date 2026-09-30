// fc_vehicle_readings / fc_vehicle_reading_photos access. A dashboard photo
// uploads after its reading (live or from the offline queue) tagged with the
// reading's device id, so the two tables are joined on read — either can land
// first. Spec: docs/superpowers/specs/2026-09-30-dashboard-readings-design.md
import { sql } from '@/lib/db';
import type { Energy, ReadingCheckpoint, ReadingInput, ReadingRole, ReadingView } from '@/lib/vehicleReadings';

type Pool = { request: () => sql.Request };

export type StoredReading = ReadingView;

const iso = (v: unknown): string | null =>
  v instanceof Date ? v.toISOString() : v ? new Date(String(v)).toISOString() : null;

/**
 * Store one check. A re-capture at the same (job, role, checkpoint, visit)
 * replaces the earlier one; a replay of the same device reading id is a no-op.
 */
export async function saveReading(
  pool: Pool,
  a: {
    jobId: string;
    visitSeq: number | null;
    role: ReadingRole;
    checkpoint: ReadingCheckpoint;
    vehicleNo: string | null;
    input: ReadingInput;
    mobileUserId: string;
    capturedBy: string;
  },
): Promise<'SAVED' | 'DUPLICATE'> {
  const dup = await pool
    .request()
    .input('user', sql.NVarChar(100), a.mobileUserId)
    .input('key', sql.NVarChar(100), a.input.clientReadingId)
    .query('SELECT TOP 1 id FROM fc_vehicle_readings WHERE mobile_user_id = @user AND client_reading_id = @key');
  if (dup.recordset[0]) return 'DUPLICATE';

  await pool
    .request()
    .input('job', sql.NVarChar(100), a.jobId)
    .input('role', sql.VarChar(12), a.role)
    .input('checkpoint', sql.VarChar(12), a.checkpoint)
    .input('seq', sql.Int, a.visitSeq)
    .query(`
      DELETE FROM fc_vehicle_readings
      WHERE job_id = @job AND role = @role AND stage = @checkpoint
        AND ((@seq IS NULL AND visit_seq IS NULL) OR visit_seq = @seq)
    `);

  const r = a.input;
  await pool
    .request()
    .input('job', sql.NVarChar(100), a.jobId)
    .input('seq', sql.Int, a.visitSeq)
    .input('role', sql.VarChar(12), a.role)
    .input('checkpoint', sql.VarChar(12), a.checkpoint)
    .input('veh', sql.NVarChar(20), a.vehicleNo?.slice(0, 20) ?? null)
    .input('odometer', sql.Int, r.odometer)
    .input('energy', sql.VarChar(4), r.energy)
    .input('fuel', sql.TinyInt, r.energy === 'FUEL' ? r.fuelEighths ?? null : null)
    .input('battery', sql.TinyInt, r.energy === 'EV' ? r.batteryPct ?? null : null)
    .input('taken', sql.DateTime2, r.photoTakenAt ? new Date(r.photoTakenAt) : null)
    .input('key', sql.NVarChar(100), r.clientReadingId)
    .input('user', sql.NVarChar(100), a.mobileUserId)
    .input('by', sql.NVarChar(255), a.capturedBy.slice(0, 255))
    .query(`
      INSERT INTO fc_vehicle_readings (
        job_id, visit_seq, role, stage, vehicle_no, odometer_km, energy,
        fuel_eighths, battery_pct, photo_taken_at, client_reading_id, mobile_user_id, captured_by
      ) VALUES (
        @job, @seq, @role, @checkpoint, @veh, @odometer, @energy,
        @fuel, @battery, @taken, @key, @user, @by
      )
    `);
  return 'SAVED';
}

/** Every reading on the job with its dashboard photo (null until it lands). */
export async function listReadings(pool: Pool, jobId: string): Promise<StoredReading[]> {
  const res = await pool
    .request()
    .input('job', sql.NVarChar(100), jobId)
    .query<Record<string, unknown>>(`
      SELECT r.role, r.stage, r.visit_seq, r.vehicle_no, r.odometer_km, r.energy,
             r.fuel_eighths, r.battery_pct, r.photo_taken_at, r.captured_by, r.captured_at,
             ph.url AS photo_url
      FROM fc_vehicle_readings r
      OUTER APPLY (
        SELECT TOP 1 p.url FROM fc_vehicle_reading_photos p
        WHERE p.client_reading_id = r.client_reading_id AND p.mobile_user_id = r.mobile_user_id
        ORDER BY p.created_at DESC
      ) ph
      WHERE r.job_id = @job
      ORDER BY r.captured_at ASC
    `);
  return res.recordset.map((row) => ({
    role: row.role as ReadingRole,
    checkpoint: row.stage as ReadingCheckpoint,
    visitSeq: row.visit_seq == null ? null : Number(row.visit_seq),
    vehicleNo: (row.vehicle_no as string | null) ?? null,
    odometer: Number(row.odometer_km),
    energy: row.energy as Energy,
    fuelEighths: row.fuel_eighths == null ? null : Number(row.fuel_eighths),
    batteryPct: row.battery_pct == null ? null : Number(row.battery_pct),
    photoTakenAt: iso(row.photo_taken_at),
    photoUrl: (row.photo_url as string | null) ?? null,
    capturedBy: (row.captured_by as string | null) ?? null,
    capturedAt: iso(row.captured_at) ?? '',
  }));
}

/** Link an uploaded dashboard photo to its reading (by device reading id). */
export async function attachReadingPhoto(
  pool: Pool,
  a: { clientReadingId: string; mobileUserId: string; url: string },
): Promise<void> {
  await pool
    .request()
    .input('key', sql.NVarChar(100), a.clientReadingId)
    .input('user', sql.NVarChar(100), a.mobileUserId)
    .input('url', sql.NVarChar(500), a.url)
    .query(`
      IF NOT EXISTS (SELECT 1 FROM fc_vehicle_reading_photos WHERE url = @url)
        INSERT INTO fc_vehicle_reading_photos (client_reading_id, mobile_user_id, url)
        VALUES (@key, @user, @url)
    `);
}
