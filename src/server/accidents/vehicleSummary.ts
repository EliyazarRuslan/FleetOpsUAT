// Accident summary for one vehicle (spec 2026-10-23 §7): the block on the
// Vehicle History header. Incident cases only — legacy register rows carry
// the sheet-import time as created_at, so they would distort "last 12
// months"; they are counted separately so the block never hides them.
//
// Downtime per case runs from accident_at (else notified_at) to
// vehicle_returned_at (else cleared_at). An open case counts up to today only
// while the vehicle is actually off the road (TOWED / IN_WORKSHOP /
// UNDER_REPAIR / QC); an open MINOR case still on the road adds nothing.
import { getReadPool, sql } from '@/lib/db';
import { accidentSasEnabled } from '@/lib/accidents/flag';
import type { AccidentSeverity } from '@/lib/accidents/vocabulary';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { hasAccidentManagementSchema } from './schema';

export interface VehicleAccidentSummary {
  incidents12m: number;
  incidentsAll: number;
  /** Legacy register rows (no incident no.) for the same plate. */
  legacyCases: number;
  downtimeDays: number;
  /** SGD, all live cost lines on the plate's incident cases. */
  repairCost: number;
  worstSeverity: AccidentSeverity | null;
}

interface Row {
  incidents_all: number | null;
  incidents_12m: number | null;
  legacy_cases: number | null;
  downtime_days: number | null;
  worst: number | null;
  repair_cost: number | string | null;
}

const WORST: Record<number, AccidentSeverity | null> = { 0: null, 1: 'MINOR', 2: 'MAJOR' };

export function toVehicleAccidentSummary(r: Row | undefined): VehicleAccidentSummary {
  return {
    incidents12m: Number(r?.incidents_12m ?? 0),
    incidentsAll: Number(r?.incidents_all ?? 0),
    legacyCases: Number(r?.legacy_cases ?? 0),
    downtimeDays: Math.max(0, Number(r?.downtime_days ?? 0)),
    repairCost: Math.round(Number(r?.repair_cost ?? 0) * 100) / 100,
    worstSeverity: WORST[Number(r?.worst ?? 0)] ?? null,
  };
}

/** Null while the flag is off or the schema is missing (the header shows nothing). */
export async function vehicleAccidentSummary(rawPlate: string): Promise<VehicleAccidentSummary | null> {
  if (!accidentSasEnabled()) return null;
  const pool = await getReadPool();
  if (!(await hasAccidentManagementSchema(pool))) return null;
  const r = await pool.request()
    .input('plate', sql.NVarChar(50), normalizeVehiclePlate(rawPlate))
    .query<Row>(`
      WITH inc AS (
        SELECT id, severity,
               COALESCE(accident_at, notified_at) AS started_at,
               COALESCE(vehicle_returned_at, cleared_at,
                        CASE WHEN status IN ('TOWED', 'IN_WORKSHOP', 'UNDER_REPAIR', 'QC') THEN GETDATE() END) AS ended_at
        FROM fc_accident_cases
        WHERE vehicle_number = @plate AND incident_no IS NOT NULL
      )
      SELECT
        (SELECT COUNT(*) FROM inc) AS incidents_all,
        (SELECT COUNT(*) FROM inc WHERE started_at >= DATEADD(MONTH, -12, GETDATE())) AS incidents_12m,
        (SELECT COUNT(*) FROM fc_accident_cases WHERE vehicle_number = @plate AND incident_no IS NULL) AS legacy_cases,
        (SELECT SUM(DATEDIFF(DAY, started_at, ended_at)) FROM inc WHERE ended_at IS NOT NULL AND started_at IS NOT NULL AND ended_at >= started_at) AS downtime_days,
        (SELECT MAX(CASE severity WHEN 'MAJOR' THEN 2 WHEN 'MINOR' THEN 1 ELSE 0 END) FROM inc) AS worst,
        (SELECT SUM(k.amount) FROM fc_accident_costs k JOIN inc ON inc.id = k.case_id WHERE k.deleted_at IS NULL) AS repair_cost`);
  return toVehicleAccidentSummary(r.recordset[0]);
}
