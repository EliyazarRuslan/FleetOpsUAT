// Vehicle History source — workshop visits (`workshop_jobs`).
import { getReadPool, sql } from '@/lib/db';
import type { SourceStats, TimeRange, VehicleHistorySource, VehicleRef, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, detailLine, event, metaOf, oneLine, toIso } from '../util';

const LINK = '/workshop';

interface WorkshopRow {
  id: string;
  workshop_name: string | null;
  work_order_number: string | null;
  repair_type: string | null;
  status: string | null;
  mileage_in: number | null;
  mileage_out: number | null;
  quotation_amount: string | number | null;
  quotation_status: string | null;
  notes: string | null;
  checked_in_at: Date | null;
  completed_at: Date | null;
  created_by: string | null;
}

/** DECIMAL(12,2) SGD — never cents (AGENTS.md money convention). mssql hands
 *  it back as a string to preserve precision, so format, don't arithmetic. */
function money(value: string | number | null): string | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? `SGD ${n.toFixed(2)}` : null;
}

export const workshopSource: VehicleHistorySource = {
  type: 'workshop',

  async fetch(ref: VehicleRef, range: TimeRange): Promise<VehicleTimelineEvent[]> {
    if (!ref.vehicleId) return [];
    const pool = await getReadPool();

    const result = await pool.request()
      .input('vid', sql.NVarChar(100), ref.vehicleId)
      .input('from', sql.DateTime2, range.from)
      .input('to', sql.DateTime2, range.to)
      .query<WorkshopRow>(`
        SELECT TOP (${ROW_CAP})
               w.id, w.workshop_name, w.work_order_number, w.repair_type, w.status,
               w.mileage_in, w.mileage_out, w.quotation_amount, w.quotation_status,
               w.notes, w.checked_in_at, w.completed_at, u.full_name AS created_by
        FROM workshop_jobs w
        LEFT JOIN users u ON u.id = w.created_by_user_id
        WHERE w.vehicle_id = @vid
          AND w.checked_in_at < @to
          AND (w.completed_at IS NULL OR w.completed_at >= @from)
        ORDER BY w.checked_in_at DESC
      `);

    return compact(result.recordset.flatMap((row) => {
      const amount = money(row.quotation_amount);
      const shared = metaOf({
        Workshop: row.workshop_name,
        'Repair type': row.repair_type,
        'Work order': row.work_order_number,
        Quotation: amount,
        'Quotation status': row.quotation_status,
        'Mileage in': row.mileage_in,
        'Mileage out': row.mileage_out,
        Notes: row.notes,
      });

      return [
        event(row.checked_in_at, {
          id: `workshop:${row.id}:checkin`,
          type: 'workshop',
          title: 'Checked in to workshop',
          actor: oneLine(row.created_by),
          detail: detailLine(row.workshop_name, row.repair_type, amount),
          link: LINK,
          meta: shared,
        }),
        event(row.completed_at, {
          id: `workshop:${row.id}:completed`,
          type: 'workshop',
          title: 'Workshop job completed',
          detail: detailLine(row.workshop_name, row.repair_type, amount),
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
      .query<{ total: number; earliest: Date | null }>(`
        SELECT COUNT(*) + COUNT(completed_at) AS total, MIN(checked_in_at) AS earliest
        FROM workshop_jobs WHERE vehicle_id = @vid
      `);
    const r = result.recordset[0];
    return { count: r?.total ?? 0, earliest: toIso(r?.earliest) };
  },
};
