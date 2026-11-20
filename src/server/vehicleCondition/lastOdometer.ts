// The last odometer FleetOps holds for a vehicle, whichever job or voucher
// recorded it: dashboard readings (fc_vehicle_readings) and saved voucher
// conditions (fc_vehicle_conditions). A starting value for a check-out's
// odometer when the voucher's own job has no reading — the CCR still reads the
// dashboard and confirms.
import { sql } from '@/lib/db';
import { normalizePlate, PLATE_NORM_SQL } from './rows';
import type { SectionPrefill } from './prefill';

type Pool = { request: () => sql.Request };

export interface LastOdometer {
  odometerKm: number;
  capturedAt: string;
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : v ? new Date(String(v)).toISOString() : '');

/** Normalised plate → newest recorded odometer. Never throws: a failed lookup reads as nothing known. */
export async function loadLastOdometers(pool: Pool, plates: readonly string[]): Promise<Map<string, LastOdometer>> {
  const out = new Map<string, LastOdometer>();
  const wanted = [...new Set(plates.map((p) => normalizePlate(p)).filter(Boolean))];
  if (wanted.length === 0) return out;
  try {
    const req = pool.request();
    wanted.forEach((p, i) => req.input(`p${i}`, sql.NVarChar(50), p));
    const list = wanted.map((_, i) => `@p${i}`).join(', ');
    const res = await req.query<Record<string, unknown>>(`
      SELECT plate, odometer_km, captured_at FROM (
        SELECT x.plate, x.odometer_km, x.captured_at,
               ROW_NUMBER() OVER (PARTITION BY x.plate ORDER BY x.captured_at DESC) AS rn
        FROM (
          SELECT ${PLATE_NORM_SQL('r.vehicle_no')} AS plate, r.odometer_km, r.captured_at
          FROM fc_vehicle_readings r
          WHERE ${PLATE_NORM_SQL('r.vehicle_no')} IN (${list})
          UNION ALL
          SELECT c.vehicle_number AS plate, c.odometer_km, COALESCE(c.captured_at, c.updated_at) AS captured_at
          FROM fc_vehicle_conditions c
          WHERE c.vehicle_number IN (${list}) AND c.odometer_km IS NOT NULL
        ) x
        WHERE x.captured_at IS NOT NULL
      ) y WHERE y.rn = 1
    `);
    for (const r of res.recordset) {
      out.set(normalizePlate(String(r.plate ?? '')), { odometerKm: Number(r.odometer_km), capturedAt: iso(r.captured_at) });
    }
  } catch (error) {
    console.error('[vehicle-condition] last odometer lookup failed', error);
  }
  return out;
}

export type SectionPrefillWithLast = SectionPrefill & { lastOdometer: LastOdometer | null };

/**
 * Each section with its vehicle's last odometer. A CHECK_IN never gets one:
 * the car has been driven since, so an old figure there would only mislead.
 */
export function withLastOdometers(
  sections: readonly SectionPrefill[],
  known: ReadonlyMap<string, LastOdometer>,
): SectionPrefillWithLast[] {
  return sections.map((s) => ({
    ...s,
    lastOdometer: s.role !== 'CHECK_IN' && s.vehicleNumber ? known.get(normalizePlate(s.vehicleNumber)) ?? null : null,
  }));
}
