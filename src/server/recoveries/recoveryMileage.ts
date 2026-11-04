import { sql } from '@/lib/db';
import { formatKm, parseMileage } from '@/lib/mileage';
import type { DetailingExecutor } from '@/server/mobile/detailingReportStore';

/**
 * Recovery-lane Current Mileage, keyed straight into the form's Vehicle
 * section (the recovery lane is exempt from the Start-sheet reading, so the
 * SRT types the odometer once they reach the vehicle). Written onto the same
 * fc_detailing_jobs.current_mileage column a Start / COLLECTED reading uses.
 */

/** A reading below the floor: the message, and the floor itself for the 400 body. */
export interface RecoveryMileageFloorError {
  error: string;
  /** The vehicle's last servicing mileage — already shown to the CCR in the form, not sensitive. */
  floorKm: number;
}

/** Floor error for `km` against the job vehicle's last servicing mileage, or null when fine. */
export async function recoveryMileageError(
  db: DetailingExecutor,
  jobId: string,
  km: number,
): Promise<RecoveryMileageFloorError | null> {
  const res = await db
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ last_servicing_mileage: string | null }>(`
      SELECT fl.last_servicing_mileage
      FROM fc_detailing_jobs j
      LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = j.vehicle_number
      WHERE j.id = @id
    `);
  const floor = parseMileage(res.recordset[0]?.last_servicing_mileage ?? null);
  if (floor != null && km < floor) {
    return { error: `Current mileage cannot be less than the last servicing mileage (${formatKm(floor)} km)`, floorKm: floor };
  }
  return null;
}

/** Store `km` as the job's current mileage — skipped when it is unchanged, so the stamp keeps its original author. */
export async function writeRecoveryMileage(
  db: DetailingExecutor,
  jobId: string,
  km: number,
  by: string,
): Promise<void> {
  await db
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .input('km', sql.Int, km)
    .input('by', sql.NVarChar(255), by.slice(0, 255))
    .query(`
      UPDATE fc_detailing_jobs
      SET current_mileage = @km, current_mileage_at = GETDATE(), current_mileage_by = @by, updated_at = GETDATE()
      WHERE id = @id AND (current_mileage IS NULL OR current_mileage <> @km)
    `);
}
