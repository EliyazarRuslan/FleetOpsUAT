import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { rolesOf } from '@/types/auth';
import { canViewModule } from '@/server/fieldPermissions';
import { patchVehicleAvailability } from '@/server/vehicleAvailability/patchRow';
import { requireModuleCreate } from '@/server/accessControl';

/**
 * GET /api/vehicle-availability
 *
 * Read-only listing of the Vehicle Availability register
 * (fc_vehicle_availability, imported from the ops Excel workbook).
 *
 * Query params:
 *   tab      — required: available | loust | long-term (maps to source_tab)
 *   q        — optional plate/replacement-info/model/customer/company search
 *              (replacement_info holds "Replacement for <plate>", so the same
 *              term finds a row by the vehicle it is covering)
 *   status   — optional exact status filter
 *   category — optional exact category filter
 *
 * Stats are computed over the whole tab (filtered only by source_tab) so KPI
 * chips keep showing tab totals regardless of q/status/category filters.
 */

const SOURCE_TAB_DB: Record<string, string> = {
  'close-rental': 'CLOSE_RENTAL',
  available: 'AVAILABLE',
  loust: 'LOUST',
  'long-term': 'LONG_TERM',
};

const querySchema = z.object({
  tab: z.enum(['close-rental', 'available', 'loust', 'long-term']),
  q: z.string().trim().max(120).optional(),
  status: z.string().trim().max(60).optional(),
  category: z.string().trim().max(60).optional(),
});

interface Stats {
  total: number;
  byStatus: Record<string, number>;
  byCategory: Record<string, number>;
}

const orNull = (v?: string) => (v ? v : null);

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'vehicle-availability'))) {
      return NextResponse.json({ success: false, error: 'No permission to view vehicle availability' }, { status: 403 });
    }

    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      tab: url.searchParams.get('tab') ?? undefined,
      q: url.searchParams.get('q') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
      category: url.searchParams.get('category') ?? undefined,
    });
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid query: tab must be close-rental | available | loust | long-term' },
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
        `(va.vehicle_no LIKE @q${pi} OR va.replacement_info LIKE @q${pi} OR va.make_model LIKE @q${pi} OR va.customer LIKE @q${pi} OR va.company LIKE @q${pi})`,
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
      parking: r.parking ?? null,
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
 * POST /api/vehicle-availability — add a vehicle to the availability register.
 *
 * Max lengths respect the fc_vehicle_availability DDL
 * (scripts/add-vehicle-availability-table.ts); all value columns are NVARCHAR
 * text. id is IDENTITY so it is omitted from the INSERT.
 */
const createSchema = z.object({
  vehicleNo: z
    .string()
    .trim()
    .min(1, 'Vehicle number is required')
    .max(20)
    .transform((v) => v.toUpperCase()),
  sourceTab: z.enum(['CLOSE_RENTAL', 'AVAILABLE', 'LOUST', 'LONG_TERM']).default('AVAILABLE'),
  makeModel: z.string().trim().max(255).optional(),
  colour: z.string().trim().max(50).optional(),
  status: z.string().trim().max(60).optional(),
  ownership: z.string().trim().max(120).optional(),
  location: z.string().trim().max(120).optional(),
  customer: z.string().trim().max(255).optional(),
  remarks: z.string().trim().max(4000).optional(),
  company: z.string().trim().max(255).optional(),
  sales: z.string().trim().max(100).optional(),
  mileage: z.string().trim().max(120).optional(),
  /** Tab grouping band; omitted = Unallocated. */
  category: z.string().trim().max(60).optional(),
});

export async function POST(request: NextRequest) {
  try {
    // Settings → Access Control "Create" grant; falls back to the pre-v2 role
    // allowlist until the policy marker is seeded.
    await requireModuleCreate(request, 'vehicle-availability', {
      legacyRoles: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'],
    });

    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const d = parsed.data;
    const vehicleNo = d.vehicleNo;

    const pool = await getPool();

    // A plate lives in exactly one register — refuse if it's already in the
    // availability register or in the Replacement Pool.
    const availDupe = await pool.request()
      .input('veh', sql.NVarChar(20), vehicleNo)
      .query('SELECT TOP 1 id FROM fc_vehicle_availability WHERE UPPER(vehicle_no) = @veh');
    if (availDupe.recordset.length > 0) {
      return NextResponse.json(
        { success: false, error: `${vehicleNo} is already in the Vehicle Availability register` },
        { status: 409 },
      );
    }
    const poolDupe = await pool.request()
      .input('veh', sql.NVarChar(50), vehicleNo)
      .query('SELECT TOP 1 id FROM fc_replacement_pool WHERE UPPER(vehicle) = @veh');
    if (poolDupe.recordset.length > 0) {
      return NextResponse.json(
        { success: false, error: `${vehicleNo} is already in the Replacement Pool` },
        { status: 409 },
      );
    }

    // Close Rental rows are pending close by definition (matches /move).
    const status = orNull(d.status) ?? (d.sourceTab === 'CLOSE_RENTAL' ? 'Pending Close Rental' : null);

    const insert = await pool.request()
      .input('tab', sql.NVarChar(20), d.sourceTab)
      .input('veh', sql.NVarChar(20), vehicleNo)
      .input('mm', sql.NVarChar(255), orNull(d.makeModel))
      .input('colour', sql.NVarChar(50), orNull(d.colour))
      .input('status', sql.NVarChar(60), status)
      .input('category', sql.NVarChar(60), orNull(d.category))
      .input('own', sql.NVarChar(120), orNull(d.ownership))
      .input('loc', sql.NVarChar(120), orNull(d.location))
      .input('cust', sql.NVarChar(255), orNull(d.customer))
      .input('remarks', sql.NVarChar(sql.MAX), orNull(d.remarks))
      .input('company', sql.NVarChar(255), orNull(d.company))
      .input('sales', sql.NVarChar(100), orNull(d.sales))
      .input('mileage', sql.NVarChar(120), orNull(d.mileage))
      .query(`
        INSERT INTO fc_vehicle_availability (
          source_tab, vehicle_no, make_model, colour, status, ownership,
          location, customer, remarks, company, sales, mileage, category
        )
        OUTPUT INSERTED.id
        VALUES (
          @tab, @veh, @mm, @colour, @status, @own,
          @loc, @cust, @remarks, @company, @sales, @mileage, @category
        )
      `);

    const id = (insert.recordset as Array<{ id: number }> | undefined)?.[0]?.id ?? null;
    return NextResponse.json({ success: true, data: { id } }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[vehicle-availability POST]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/**
 * PATCH /api/vehicle-availability — inline edits from the availability page.
 * The whitelist, status validation, field-level RBAC and the status →
 * Available clear live in src/server/vehicleAvailability/patchRow.ts (shared
 * with the damage settlement's vehicle status confirm).
 */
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
    const result = await patchVehicleAvailability(user, id, rawFields);
    if (!result.ok) return NextResponse.json({ success: false, error: result.error }, { status: result.status });
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
