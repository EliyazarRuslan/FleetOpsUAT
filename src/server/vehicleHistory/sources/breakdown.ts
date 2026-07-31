// Vehicle History source — recovery / breakdown cases (`breakdown_cases`).
//
// Keyed by the canonical `vehicles.id`, so a plate that exists only in the
// legacy listing contributes nothing here (and says so by returning []).
import { getReadPool, sql } from '@/lib/db';
import type { SourceStats, TimeRange, VehicleHistorySource, VehicleRef, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, detailLine, event, metaOf, oneLine, safePhotos, toIso } from '../util';

const LINK = '/recoveries';

interface CaseRow {
  id: string;
  status: string | null;
  severity: string | null;
  summary: string | null;
  location: string | null;
  incident_type: string | null;
  urgency: string | null;
  workshop_name: string | null;
  tow_vendor: string | null;
  recovery_team: string | null;
  assigned_cce: string | null;
  reported_at: Date | null;
  resolved_at: Date | null;
  reporter: string | null;
}

/** Photos for the cases this window actually covers — the subquery mirrors the
 *  main query's predicate so a long-lived vehicle doesn't pull every photo it
 *  ever had on every one of the up-to-seven slices a page walks. */
async function loadPhotos(vehicleId: string, range: TimeRange): Promise<Map<string, string[]>> {
  const pool = await getReadPool();
  const result = await pool.request()
    .input('vid', sql.NVarChar(100), vehicleId)
    .input('from', sql.DateTime2, range.from)
    .input('to', sql.DateTime2, range.to)
    .query<{ breakdown_case_id: string; url: string }>(`
      SELECT TOP (${ROW_CAP}) r.breakdown_case_id, p.url
      FROM breakdown_report_photos p
      INNER JOIN breakdown_reports r ON r.id = p.breakdown_report_id
      WHERE r.breakdown_case_id IN (
        SELECT id FROM breakdown_cases
        WHERE vehicle_id = @vid
          AND reported_at < @to
          AND (resolved_at IS NULL OR resolved_at >= @from)
      )
    `);

  const map = new Map<string, string[]>();
  for (const r of result.recordset) {
    const list = map.get(r.breakdown_case_id);
    if (list) list.push(r.url);
    else map.set(r.breakdown_case_id, [r.url]);
  }
  return map;
}

export const breakdownSource: VehicleHistorySource = {
  type: 'breakdown',

  async fetch(ref: VehicleRef, range: TimeRange): Promise<VehicleTimelineEvent[]> {
    if (!ref.vehicleId) return [];
    const pool = await getReadPool();

    const [cases, photos] = await Promise.all([
      pool.request()
        .input('vid', sql.NVarChar(100), ref.vehicleId)
        .input('from', sql.DateTime2, range.from)
        .input('to', sql.DateTime2, range.to)
        .query<CaseRow>(`
          SELECT TOP (${ROW_CAP})
                 b.id, b.status, b.severity, b.summary, b.location, b.incident_type,
                 b.urgency, b.workshop_name, b.tow_vendor, b.recovery_team, b.assigned_cce,
                 b.reported_at, b.resolved_at, u.full_name AS reporter
          FROM breakdown_cases b
          LEFT JOIN users u ON u.id = b.reported_by_user_id
          WHERE b.vehicle_id = @vid
            AND b.reported_at < @to
            AND (b.resolved_at IS NULL OR b.resolved_at >= @from)
          ORDER BY b.reported_at DESC
        `),
      loadPhotos(ref.vehicleId, range),
    ]);

    return compact(cases.recordset.flatMap((row) => {
      const shared = metaOf({
        Type: row.incident_type,
        Severity: row.severity,
        Urgency: row.urgency,
        Location: row.location,
        Workshop: row.workshop_name,
        'Tow vendor': row.tow_vendor,
        'Recovery team': row.recovery_team,
        CCE: row.assigned_cce,
      });

      return [
        event(row.reported_at, {
          id: `breakdown:${row.id}:reported`,
          type: 'breakdown',
          title: row.incident_type === 'ACCIDENT' ? 'Accident reported to recovery' : 'Breakdown reported',
          actor: oneLine(row.reporter),
          detail: detailLine(row.summary, row.location),
          link: LINK,
          photos: safePhotos(photos.get(row.id) ?? []),
          meta: shared,
        }),
        event(row.resolved_at, {
          id: `breakdown:${row.id}:resolved`,
          type: 'breakdown',
          title: 'Breakdown resolved',
          actor: oneLine(row.assigned_cce),
          detail: detailLine(row.summary, row.workshop_name),
          link: LINK,
          meta: shared,
        }),
      ];
    }));
  },

  async stats(ref: VehicleRef): Promise<SourceStats> {
    if (!ref.vehicleId) return { count: 0, earliest: null };
    const pool = await getReadPool();
    const result = await pool.request()
      .input('vid', sql.NVarChar(100), ref.vehicleId)
      // COUNT(col) skips nulls — one event per case, plus one per resolution.
      .query<{ total: number; earliest: Date | null }>(`
        SELECT COUNT(*) + COUNT(resolved_at) AS total, MIN(reported_at) AS earliest
        FROM breakdown_cases WHERE vehicle_id = @vid
      `);
    const r = result.recordset[0];
    return { count: r?.total ?? 0, earliest: toIso(r?.earliest) };
  },
};
