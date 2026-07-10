import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { canonicalAvailabilityStatus } from '@/lib/availabilityStatus';
import { logPatchAudit } from '@/server/audit';

/**
 * GET /api/vehicle-availability
 *
 * Read-only listing of the Vehicle Availability register
 * (fc_vehicle_availability, imported from the ops Excel workbook).
 *
 * Query params:
 *   tab      — required: available | loust | long-term (maps to source_tab)
 *   q        — optional plate/model/customer/company search
 *   status   — optional exact status filter
 *   category — optional exact category filter
 *
 * Stats are computed over the whole tab (filtered only by source_tab) so KPI
 * chips keep showing tab totals regardless of q/status/category filters.
 */

const SOURCE_TAB_DB: Record<string, string> = {
  available: 'AVAILABLE',
  loust: 'LOUST',
  'long-term': 'LONG_TERM',
};

const querySchema = z.object({
  tab: z.enum(['available', 'loust', 'long-term']),
  q: z.string().trim().max(120).optional(),
  status: z.string().trim().max(60).optional(),
  category: z.string().trim().max(60).optional(),
});

interface Stats {
  total: number;
  byStatus: Record<string, number>;
  byCategory: Record<string, number>;
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      tab: url.searchParams.get('tab') ?? undefined,
      q: url.searchParams.get('q') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
      category: url.searchParams.get('category') ?? undefined,
    });
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid query: tab must be available | loust | long-term' },
        { status: 400 },
      );
    }
    const { tab, q, status, category } = parsed.data;
    const sourceTab = SOURCE_TAB_DB[tab];

    const pool = await getReadPool();
    const req = pool.request();
    req.input('tab', sql.NVarChar(20), sourceTab);

    const conditions: string[] = ['va.source_tab = @tab'];
    let pi = 0;
    if (status) {
      req.input(`s${pi}`, sql.NVarChar, status);
      conditions.push(`va.status = @s${pi}`);
      pi++;
    }
    if (category) {
      req.input(`c${pi}`, sql.NVarChar, category);
      conditions.push(`va.category = @c${pi}`);
      pi++;
    }
    if (q) {
      req.input(`q${pi}`, sql.NVarChar, `%${q}%`);
      conditions.push(
        `(va.vehicle_no LIKE @q${pi} OR va.make_model LIKE @q${pi} OR va.customer LIKE @q${pi} OR va.company LIKE @q${pi})`,
      );
      pi++;
    }

    // Available + LOUST group by category on the page; Long Term is a flat register.
    const orderBy = tab === 'long-term' ? 'ORDER BY va.vehicle_no' : 'ORDER BY va.category, va.vehicle_no';

    const result = await req.query(`
      SELECT va.*
      FROM fc_vehicle_availability va
      WHERE ${conditions.join(' AND ')}
      ${orderBy}
    `);

    // Tab-wide stats — deliberately ignores q/status/category so KPI chips
    // always reflect the whole tab.
    const statsResult = await pool
      .request()
      .input('tab', sql.NVarChar(20), sourceTab)
      .query(`
        SELECT status, category, COUNT(*) AS cnt
        FROM fc_vehicle_availability
        WHERE source_tab = @tab
        GROUP BY status, category
      `);

    const stats: Stats = { total: 0, byStatus: {}, byCategory: {} };
    for (const row of statsResult.recordset as Array<{ status: string | null; category: string | null; cnt: number }>) {
      stats.total += row.cnt;
      if (row.status != null && row.status !== '') {
        stats.byStatus[row.status] = (stats.byStatus[row.status] ?? 0) + row.cnt;
      }
      if (row.category != null && row.category !== '') {
        stats.byCategory[row.category] = (stats.byCategory[row.category] ?? 0) + row.cnt;
      }
    }

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      sourceTab: r.source_tab,
      category: r.category,
      obuUnit: r.obu_unit,
      vehicleNo: r.vehicle_no,
      makeModel: r.make_model,
      colour: r.colour,
      ordDate: r.ord_date,
      status: r.status,
      ageYears: r.age_years,
      mileage: r.mileage,
      contractEndDate: r.contract_end_date,
      vepInstall: r.vep_install,
      dateOut: r.date_out,
      daysOut: r.days_out,
      dateReadyToReturn: r.date_ready_to_return,
      remarks: r.remarks,
      cartrack: r.cartrack,
      carParkLocation: r.car_park_location,
      inCarCamera: r.in_car_camera,
      ownership: r.ownership,
      location: r.location,
      replacementInfo: r.replacement_info,
      le: r.le,
      customer: r.customer,
      reservationDate: r.reservation_date,
      testDriveDatetime: r.test_drive_datetime,
      rollOutDate: r.roll_out_date,
      rentalPeriodSt: r.rental_period_st,
      rentalPeriodLt: r.rental_period_lt,
      company: r.company,
      sales: r.sales,
    }));

    return NextResponse.json({ success: true, data, stats });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/**
 * PATCH /api/vehicle-availability — inline edits from the availability page.
 *
 * Whitelist below maps camelCase API fields to columns with their NVARCHAR
 * sizes. status is validated against the canonical Status legend; everything
 * else is free text (Excel-sourced register — dates stored as ISO text).
 * This register is standalone ops data; status changes here deliberately do
 * NOT cascade to vehicle_statuses (values like Interim/Limo have no canonical
 * equivalent).
 */
const EDITABLE_FIELDS: Record<string, { col: string; max: number }> = {
  status: { col: 'status', max: 60 },
  category: { col: 'category', max: 60 },
  remarks: { col: 'remarks', max: 4000 },
  mileage: { col: 'mileage', max: 120 },
  customer: { col: 'customer', max: 255 },
  dateOut: { col: 'date_out', max: 20 },
  daysOut: { col: 'days_out', max: 20 },
  dateReadyToReturn: { col: 'date_ready_to_return', max: 30 },
  location: { col: 'location', max: 120 },
  ordDate: { col: 'ord_date', max: 20 },
  vepInstall: { col: 'vep_install', max: 60 },
  contractEndDate: { col: 'contract_end_date', max: 20 },
  company: { col: 'company', max: 255 },
  sales: { col: 'sales', max: 100 },
};

const AUDIT_FIELD_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(EDITABLE_FIELDS).map(([k, v]) => [k, v.col]),
);

const patchSchema = z
  .object({ id: z.number().int().positive() })
  .catchall(z.string().max(4000));

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json().catch(() => null);
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid body' }, { status: 400 });
    }
    const { id, ...rawFields } = parsed.data;
    const fields = Object.entries(rawFields).filter(([k]) => EDITABLE_FIELDS[k]);
    if (fields.length === 0) {
      return NextResponse.json({ success: false, error: 'No editable fields' }, { status: 400 });
    }

    const pool = await getPool();
    const req = pool.request().input('id', sql.Int, id);
    const setClauses: string[] = [];
    const audited: Record<string, string> = {};
    for (const [key, rawValue] of fields) {
      const def = EDITABLE_FIELDS[key];
      let value = String(rawValue).trim();
      if (value.length > def.max) {
        return NextResponse.json({ success: false, error: `${key} exceeds ${def.max} characters` }, { status: 400 });
      }
      if (key === 'status') {
        const canonical = canonicalAvailabilityStatus(value);
        if (!canonical) {
          return NextResponse.json({ success: false, error: `Unknown status "${value}"` }, { status: 400 });
        }
        value = canonical;
      }
      req.input(key, key === 'remarks' ? sql.NVarChar(sql.MAX) : sql.NVarChar(def.max), value || null);
      setClauses.push(`${def.col} = @${key}`);
      audited[key] = value;
    }
    setClauses.push('updated_at = SYSUTCDATETIME()');

    const result = await req.query(`
      UPDATE fc_vehicle_availability SET ${setClauses.join(', ')} WHERE id = @id;
      SELECT @@ROWCOUNT AS n;
    `);
    const n = (result.recordset as Array<{ n: number }> | undefined)?.[0]?.n ?? 0;
    if (n === 0) return NextResponse.json({ success: false, error: 'Row not found' }, { status: 404 });

    // Audit log — best-effort, non-blocking.
    logPatchAudit(user, 'vehicle-availability', 'fc_vehicle_availability', String(id), audited, AUDIT_FIELD_MAP)
      .catch((e) => console.error('[vehicle-availability PATCH] audit failed:', e));

    // Status back to Available = unassign — mirror the Replacement Pool clear:
    // wipe replacement_info here, detach from any detailing job, and reset a
    // matching pool row. Best-effort; never fails the PATCH.
    if (audited.status === 'Available') {
      try {
        const rowResult = await pool.request()
          .input('rid', sql.Int, id)
          .query('SELECT vehicle_no, replacement_info FROM fc_vehicle_availability WHERE id = @rid');
        const row = rowResult.recordset[0];
        if (row?.vehicle_no && row?.replacement_info) {
          await pool.request()
            .input('rid2', sql.Int, id)
            .query('UPDATE fc_vehicle_availability SET replacement_info = NULL, updated_at = SYSUTCDATETIME() WHERE id = @rid2');
          await pool.request()
            .input('rv', sql.NVarChar(50), row.vehicle_no)
            .query(`
              UPDATE fc_detailing_jobs
              SET replacement_vehicle = NULL, replacement_vehicle_model = NULL, rpl_veh_location = NULL, updated_at = GETDATE()
              WHERE replacement_vehicle = @rv
            `);
          await pool.request()
            .input('rv2', sql.NVarChar(50), row.vehicle_no)
            .query(`
              UPDATE fc_replacement_pool
              SET status = 'Available', replacement_for = NULL, updated_at = GETDATE()
              WHERE vehicle = @rv2 AND status = 'Replacement'
            `);
        }
      } catch (clearErr) {
        console.error('[vehicle-availability status→Available clear]', clearErr);
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
