// Latest dashboard reading per (role, checkpoint) for a job — the summary the
// mobile readings GET and the vehicle-condition prefill share. No photo URLs.
import { sql } from '@/lib/db';
import type { Energy, ReadingCheckpoint, ReadingRole } from '@/lib/vehicleReadings';

type Pool = { request: () => sql.Request };

export interface LatestReading {
  role: ReadingRole;
  checkpoint: ReadingCheckpoint;
  visitSeq: number | null;
  /** The plate the reading was saved with; null on rows saved without one. */
  vehicleNo: string | null;
  odometer: number;
  energy: Energy;
  fuelEighths: number | null;
  batteryPct: number | null;
  capturedAt: string;
}

const iso = (v: unknown): string =>
  v instanceof Date ? v.toISOString() : v ? new Date(String(v)).toISOString() : '';

/**
 * One row per (role, checkpoint), newest first by capture time. With a
 * `visitSeq`, only that visit's readings count — plus job-level rows
 * (visit_seq NULL: replacement HANDOVER/RETURN and legacy readings), which
 * belong to every visit.
 */
export async function listLatestReadings(pool: Pool, jobId: string, visitSeq: number | null): Promise<LatestReading[]> {
  const res = await pool
    .request()
    .input('job', sql.NVarChar(100), jobId)
    .input('seq', sql.Int, visitSeq)
    .query<Record<string, unknown>>(`
      SELECT role, stage, visit_seq, vehicle_no, odometer_km, energy, fuel_eighths, battery_pct, captured_at
      FROM (
        SELECT r.role, r.stage, r.visit_seq, r.vehicle_no, r.odometer_km, r.energy, r.fuel_eighths, r.battery_pct, r.captured_at,
               ROW_NUMBER() OVER (PARTITION BY r.role, r.stage ORDER BY r.captured_at DESC) AS rn
        FROM fc_vehicle_readings r
        WHERE r.job_id = @job AND (@seq IS NULL OR r.visit_seq = @seq OR r.visit_seq IS NULL)
      ) x
      WHERE x.rn = 1
      ORDER BY x.captured_at ASC
    `);
  return res.recordset.map((row) => ({
    role: row.role as ReadingRole,
    checkpoint: row.stage as ReadingCheckpoint,
    visitSeq: row.visit_seq == null ? null : Number(row.visit_seq),
    vehicleNo: typeof row.vehicle_no === 'string' && row.vehicle_no.trim() ? row.vehicle_no.trim() : null,
    odometer: Number(row.odometer_km),
    energy: row.energy as Energy,
    fuelEighths: row.fuel_eighths == null ? null : Number(row.fuel_eighths),
    batteryPct: row.battery_pct == null ? null : Number(row.battery_pct),
    capturedAt: iso(row.captured_at),
  }));
}
