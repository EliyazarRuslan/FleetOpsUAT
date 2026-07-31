// Vehicle History source — wash jobs.
//
// Washes are `jobs` rows with job_type = 'WASH'; the wash-jobs route reuses
// two generic columns (documented at src/app/api/wash-jobs/route.ts:26):
// `branch_code` holds the wash vendor, `coordinator_name` holds the notes.
import { getReadPool, sql } from '@/lib/db';
import type { SourceStats, TimeRange, VehicleHistorySource, VehicleRef, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, detailLine, event, metaOf, oneLine, toIso } from '../util';

const LINK = '/wash-jobs';

interface WashRow {
  id: string;
  title: string | null;
  status: string | null;
  priority: string | null;
  branch_code: string | null;
  coordinator_name: string | null;
  scheduled_start_at: Date | null;
  created_at: Date | null;
  created_by: string | null;
}

export const washSource: VehicleHistorySource = {
  type: 'wash',

  async fetch(ref: VehicleRef, range: TimeRange): Promise<VehicleTimelineEvent[]> {
    if (!ref.vehicleId) return [];
    const pool = await getReadPool();

    const result = await pool.request()
      .input('vid', sql.NVarChar(100), ref.vehicleId)
      .input('from', sql.DateTime2, range.from)
      .input('to', sql.DateTime2, range.to)
      .query<WashRow>(`
        SELECT TOP (${ROW_CAP})
               j.id, j.title, j.status, j.priority, j.branch_code, j.coordinator_name,
               j.scheduled_start_at, j.created_at, u.full_name AS created_by
        FROM jobs j
        LEFT JOIN users u ON u.id = j.created_by_user_id
        WHERE j.job_type = 'WASH' AND j.source_vehicle_id = @vid
          AND j.created_at >= @from AND j.created_at < @to
        ORDER BY j.created_at DESC
      `);

    return compact(result.recordset.map((row) => event(row.created_at, {
      id: `wash:${row.id}`,
      type: 'wash',
      title: 'Wash scheduled',
      actor: oneLine(row.created_by),
      detail: detailLine(row.branch_code, row.title, row.status),
      link: LINK,
      meta: metaOf({
        Vendor: row.branch_code,
        Status: row.status,
        Priority: row.priority,
        Scheduled: row.scheduled_start_at,
        Notes: row.coordinator_name,
      }),
    })));
  },

  async stats(ref: VehicleRef): Promise<SourceStats> {
    if (!ref.vehicleId) return { count: 0, earliest: null };
    const pool = await getReadPool();
    const result = await pool.request()
      .input('vid', sql.NVarChar(100), ref.vehicleId)
      .query<{ total: number; earliest: Date | null }>(`
        SELECT COUNT(*) AS total, MIN(created_at) AS earliest FROM jobs
        WHERE job_type = 'WASH' AND source_vehicle_id = @vid
      `);
    const r = result.recordset[0];
    return { count: r?.total ?? 0, earliest: toIso(r?.earliest) };
  },
};
