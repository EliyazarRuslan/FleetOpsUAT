import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { pageMovementRows, sortMovementRows } from './paging';

/**
 * GET /api/fleet/movement-history
 *
 * Cross-fleet vehicle movement log: when a vehicle was rented out / returned
 * and to which customer. Combines:
 *   - logged movement events (vehicle_events: VEHICLE_RETURNED / VEHICLE_RENTED_OUT)
 *   - current active rentals derived from fc_fleet_listing (customer ≠ IDLE)
 *
 * Optional `q` filters by vehicle number or customer. Optional `page` /
 * `pageSize` (≤ 500) page the log; optional `sort` (vehicleNumber | movement |
 * customer | date | actor) and `dir` (asc | desc) order it (default date desc); without `page` the first 500 rows return as
 * before. `meta.total` is always the full match count.
 */
interface MovementRow {
  id: string;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  movement: 'RENTED_OUT' | 'RETURNED';
  customer: string | null;
  date: string | null;
  active: boolean;
  actor: string | null;
}

const toIso = (v: Date | string | null): string | null =>
  v instanceof Date ? v.toISOString() : v;

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const params = new URL(request.url).searchParams;
    const search = (params.get('q') || '').trim();
    const pool = await getReadPool();

    const eventReq = pool.request();
    const rentalReq = pool.request();
    if (search) {
      eventReq.input('q', sql.VarChar(120), `%${search}%`);
      rentalReq.input('q', sql.VarChar(120), `%${search}%`);
    }

    const [eventsResult, rentalsResult] = await Promise.all([
      eventReq.query<{
        id: string; vehicle_no: string | null; model: string | null;
        event_type: string; event_payload: string | null; occurred_at: Date | string | null;
        actor: string | null;
      }>(`
        SELECT e.id, v.vehicle_number AS vehicle_no, v.model,
               e.event_type, e.event_payload, e.occurred_at, u.full_name AS actor
        FROM vehicle_events e
        INNER JOIN vehicles v ON v.id = e.vehicle_id
        LEFT JOIN users u ON u.id = e.actor_user_id
        WHERE e.event_type IN ('VEHICLE_RETURNED', 'VEHICLE_RENTED_OUT')
          ${search ? 'AND (v.vehicle_number LIKE @q OR e.event_summary LIKE @q OR e.event_payload LIKE @q)' : ''}
        ORDER BY e.occurred_at DESC
      `),
      rentalReq.query<{
        vehicle_no: string | null; model: string | null; customer_name: string | null;
        contract_start_date: Date | string | null; reg_date: Date | string | null;
      }>(`
        SELECT vehicle_no, model, customer_name, contract_start_date, reg_date
        FROM fc_fleet_listing
        WHERE customer_name IS NOT NULL AND LTRIM(RTRIM(customer_name)) <> ''
          AND UPPER(customer_name) <> 'IDLE'
          ${search ? 'AND (vehicle_no LIKE @q OR customer_name LIKE @q)' : ''}
      `),
    ]);


    const rows: MovementRow[] = [];

    for (const e of eventsResult.recordset) {
      let customer: string | null = null;
      if (e.event_payload) {
        try { customer = (JSON.parse(e.event_payload) as { customer?: string }).customer ?? null; } catch { /* ignore */ }
      }
      rows.push({
        id: e.id,
        vehicleNumber: e.vehicle_no,
        vehicleModel: e.model,
        movement: e.event_type === 'VEHICLE_RETURNED' ? 'RETURNED' : 'RENTED_OUT',
        customer,
        date: toIso(e.occurred_at),
        active: false,
        actor: e.actor,
      });
    }

    for (const r of rentalsResult.recordset) {
      rows.push({
        id: `active-${r.vehicle_no}`,
        vehicleNumber: r.vehicle_no,
        vehicleModel: r.model,
        movement: 'RENTED_OUT',
        customer: r.customer_name,
        date: toIso(r.contract_start_date) ?? toIso(r.reg_date),
        active: true,
        actor: null,
      });
    }

    // Newest first by default; `?sort=` / `?dir=` reorder (blanks last).
    const { data, meta } = pageMovementRows(sortMovementRows(rows, params), params);
    return NextResponse.json({ success: true, data, meta });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
