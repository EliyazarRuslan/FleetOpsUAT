// Vehicle History source — rental movements (`vehicle_events`).
//
// Rented-out / returned are already logged as first-class events by the rental
// transitions, so this source is a straight projection. `event_payload` is the
// same JSON blob /api/fleet/movement-history reads the customer out of.
import { getReadPool, sql } from '@/lib/db';
import type { SourceStats, TimeRange, VehicleHistorySource, VehicleRef, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, detailLine, event, metaOf, oneLine, toIso } from '../util';

const RENTAL_EVENT_TYPES = "('VEHICLE_RENTED_OUT', 'VEHICLE_RETURNED')";

interface EventRow {
  id: string;
  event_type: string;
  event_summary: string | null;
  event_payload: string | null;
  occurred_at: Date | null;
  actor: string | null;
}

function payloadOf(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export const rentalSource: VehicleHistorySource = {
  type: 'rental',

  async fetch(ref: VehicleRef, range: TimeRange): Promise<VehicleTimelineEvent[]> {
    if (!ref.vehicleId) return [];
    const pool = await getReadPool();

    const result = await pool.request()
      .input('vid', sql.NVarChar(100), ref.vehicleId)
      .input('from', sql.DateTime2, range.from)
      .input('to', sql.DateTime2, range.to)
      .query<EventRow>(`
        SELECT TOP (${ROW_CAP})
               e.id, e.event_type, e.event_summary, e.event_payload, e.occurred_at,
               u.full_name AS actor
        FROM vehicle_events e
        LEFT JOIN users u ON u.id = e.actor_user_id
        WHERE e.vehicle_id = @vid
          AND e.event_type IN ${RENTAL_EVENT_TYPES}
          AND e.occurred_at >= @from AND e.occurred_at < @to
        ORDER BY e.occurred_at DESC
      `);

    return compact(result.recordset.map((row) => {
      const payload = payloadOf(row.event_payload);
      const returned = row.event_type === 'VEHICLE_RETURNED';
      return event(row.occurred_at, {
        id: `rental:${row.id}`,
        type: 'rental',
        title: returned ? 'Vehicle returned' : 'Vehicle rented out',
        actor: oneLine(row.actor),
        detail: detailLine(oneLine(payload.customer), row.event_summary),
        meta: metaOf({
          Customer: payload.customer,
          Movement: returned ? 'Returned' : 'Rented out',
          Summary: row.event_summary,
        }),
      });
    }));
  },

  async stats(ref: VehicleRef): Promise<SourceStats> {
    if (!ref.vehicleId) return { count: 0, earliest: null };
    const pool = await getReadPool();
    const result = await pool.request()
      .input('vid', sql.NVarChar(100), ref.vehicleId)
      .query<{ total: number; earliest: Date | null }>(`
        SELECT COUNT(*) AS total, MIN(occurred_at) AS earliest FROM vehicle_events
        WHERE vehicle_id = @vid AND event_type IN ${RENTAL_EVENT_TYPES}
      `);
    const r = result.recordset[0];
    return { count: r?.total ?? 0, earliest: toIso(r?.earliest) };
  },
};
