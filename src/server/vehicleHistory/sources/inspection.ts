// Vehicle History source — condition inspections (`inspections`).
//
// Plate-keyed via `vehicle_regno`. Note this table has no submitted_at column:
// submission only flips `status` and touches `updated_at`, so a submitted
// inspection is placed at `updated_at` — the closest truth available.
import { getReadPool, sql } from '@/lib/db';
import type { SourceStats, TimeRange, VehicleHistorySource, VehicleRef, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, detailLine, event, metaOf, oneLine, safePhotos, toIso } from '../util';

const LINK = '/inspections';

/** Statuses that mean the inspector has handed the inspection in. Constants
 *  only — never user input — so they are safe to inline into the SQL list. */
const SUBMITTED_STATUSES = ['submitted', 'reviewed', 'approved', 'disputed'] as const;
const SUBMITTED_SQL_LIST = `(${SUBMITTED_STATUSES.map((s) => `'${s}'`).join(', ')})`;
const isSubmitted = (status: string | null): boolean =>
  SUBMITTED_STATUSES.includes((status ?? '').toLowerCase() as typeof SUBMITTED_STATUSES[number]);

interface InspectionRow {
  id: number;
  vehicle_regno: string | null;
  vehicle_assetnum: string | null;
  inspection_type: string | null;
  status: string | null;
  mileage_reading: number | null;
  fuel_level: string | number | null;
  overall_notes: string | null;
  inspection_date: Date | null;
  created_at: Date | null;
  updated_at: Date | null;
  inspector: string | null;
}

/** Bounded to the inspections this window covers — same predicate as the main
 *  query, so a page's slices don't each re-read every photo ever taken. */
async function loadPhotos(plate: string, range: TimeRange): Promise<Map<number, string[]>> {
  const pool = await getReadPool();
  const result = await pool.request()
    .input('plate', sql.NVarChar(50), plate)
    .input('from', sql.DateTime2, range.from)
    .input('to', sql.DateTime2, range.to)
    .query<{ inspection_id: number; file_path: string }>(`
      SELECT TOP (${ROW_CAP}) p.inspection_id, p.file_path
      FROM inspection_photos p
      WHERE p.inspection_id IN (
        SELECT id FROM inspections
        WHERE vehicle_regno = @plate
          AND created_at < @to
          AND (updated_at IS NULL OR updated_at >= @from)
      )
    `);

  const map = new Map<number, string[]>();
  for (const r of result.recordset) {
    const list = map.get(r.inspection_id);
    if (list) list.push(r.file_path);
    else map.set(r.inspection_id, [r.file_path]);
  }
  return map;
}

export const inspectionSource: VehicleHistorySource = {
  type: 'inspection',

  async fetch(ref: VehicleRef, range: TimeRange): Promise<VehicleTimelineEvent[]> {
    const pool = await getReadPool();

    const [rows, photos] = await Promise.all([
      pool.request()
        .input('plate', sql.NVarChar(50), ref.vehicleNumber)
        .input('from', sql.DateTime2, range.from)
        .input('to', sql.DateTime2, range.to)
        .query<InspectionRow>(`
          SELECT TOP (${ROW_CAP})
                 i.id, i.vehicle_regno, i.vehicle_assetnum, i.inspection_type, i.status,
                 i.mileage_reading, i.fuel_level, i.overall_notes, i.inspection_date,
                 i.created_at, i.updated_at, u.full_name AS inspector
          FROM inspections i
          LEFT JOIN users u ON u.id = i.inspector_id
          WHERE i.vehicle_regno = @plate
            AND i.created_at < @to
            AND (i.updated_at IS NULL OR i.updated_at >= @from)
          ORDER BY i.created_at DESC
        `),
      loadPhotos(ref.vehicleNumber, range),
    ]);

    return compact(rows.recordset.flatMap((row) => {
      const shared = metaOf({
        Type: row.inspection_type,
        Status: row.status,
        Mileage: row.mileage_reading,
        'Fuel level': row.fuel_level,
        'Inspection date': row.inspection_date,
        Notes: row.overall_notes,
        Asset: row.vehicle_assetnum,
      });
      const urls = safePhotos(photos.get(row.id) ?? []);
      const submitted = isSubmitted(row.status);

      return [
        event(row.created_at, {
          id: `inspection:${row.id}:created`,
          type: 'inspection',
          title: 'Inspection started',
          actor: oneLine(row.inspector),
          detail: detailLine(row.inspection_type, row.status),
          link: LINK,
          meta: shared,
        }),
        submitted ? event(row.updated_at, {
          id: `inspection:${row.id}:submitted`,
          type: 'inspection',
          title: 'Inspection submitted',
          actor: oneLine(row.inspector),
          detail: detailLine(row.inspection_type, row.overall_notes),
          link: LINK,
          photos: urls,
          meta: shared,
        }) : null,
      ];
    }));
  },

  async stats(ref: VehicleRef): Promise<SourceStats> {
    const pool = await getReadPool();
    const result = await pool.request()
      .input('plate', sql.NVarChar(50), ref.vehicleNumber)
      .query<{ total: number; earliest: Date | null }>(`
        SELECT COUNT(*) + SUM(CASE WHEN LOWER(status) IN ${SUBMITTED_SQL_LIST} THEN 1 ELSE 0 END) AS total,
               MIN(created_at) AS earliest
        FROM inspections WHERE vehicle_regno = @plate
      `);
    const r = result.recordset[0];
    return { count: r?.total ?? 0, earliest: toIso(r?.earliest) };
  },
};
