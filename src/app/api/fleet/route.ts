import { rolesOf } from '@/types/auth';
import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { db } from '@/server/db';
import { logPatchAudit } from '@/server/audit';
import { filterEditableFields, canViewModule } from '@/server/fieldPermissions';
import { requireModuleCreate } from '@/server/accessControl';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { loadCceNormalizer, loadSalesmanNormalizer } from '@/server/imports/nameNormalization';
import { FLEET_LISTING_SORTABLE } from '@/lib/fleetListingSort';

const WS_ACTIVE_STATUSES = ['COMPLETED', 'CANCELLED'];

// Reflect an Operations-card "Workshop" edit onto the Workshop tracker by
// upserting a workshop_jobs row. Link-only: never changes vehicle status.
// Clearing the field cancels the active job so both views stay in sync.
async function syncWorkshopJobFromOperations(
  vehicleNo: string,
  workshopName: string,
  actorUserId: number,
): Promise<void> {
  const vehicle = await db.vehicle.findUnique({
    where: { vehicleNumber: vehicleNo },
    select: { id: true },
  });
  if (!vehicle) return; // No linked vehicle row — fleet listing text still shows via fallback.

  const activeJob = await db.workshopJob.findFirst({
    where: { vehicleId: vehicle.id, status: { notIn: WS_ACTIVE_STATUSES } },
    orderBy: { checkedInAt: 'desc' },
    select: { id: true, workshopName: true },
  });

  if (workshopName) {
    if (activeJob) {
      if (activeJob.workshopName !== workshopName) {
        await db.workshopJob.update({ where: { id: activeJob.id }, data: { workshopName } });
      }
    } else {
      await db.workshopJob.create({
        data: {
          vehicleId: vehicle.id,
          workshopName,
          repairType: 'GENERAL_REPAIR',
          status: 'CHECK_IN',
          createdByUserId: actorUserId,
        },
      });
    }
  } else if (activeJob) {
    // Field cleared → drop the active job off the tracker.
    await db.workshopJob.updateMany({
      where: { vehicleId: vehicle.id, status: { notIn: WS_ACTIVE_STATUSES } },
      data: { status: 'CANCELLED' },
    });
  }
}

const VEHICLE_SYNC_COLS: Record<string, string> = {
  cceOwner: 'cce_owner',
  backupCce: 'backup_owner',
  customer: 'customer_name',
  model: 'model',
};

const orNull = (v?: string) => (v ? v : null);

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'fleet-listing'))) {
      return NextResponse.json({ success: false, error: 'No permission to view fleet listing' }, { status: 403 });
    }

    const url = new URL(request.url);
    const search = url.searchParams.get('q')?.trim() ?? '';
    const vehicleType = url.searchParams.get('type') ?? '';
    const cce = url.searchParams.get('cce') ?? '';
    const customer = url.searchParams.get('customer')?.trim() ?? '';
    const excludeCustomer = url.searchParams.get('excludeCustomer')?.trim() ?? '';
    const overdueFilter = url.searchParams.get('overdue') ?? '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1'));
    const limit = Math.min(200, Math.max(10, parseInt(url.searchParams.get('limit') ?? '100')));
    const offset = (page - 1) * limit;

    // Whitelisted sort (column-injection safe). Defaults to vehicle_no ASC.
    // Own keys only: a prototype name (e.g. "constructor") must not resolve to a column.
    const sortParam = url.searchParams.get('sort') ?? '';
    const sortCol = Object.hasOwn(FLEET_LISTING_SORTABLE, sortParam) ? FLEET_LISTING_SORTABLE[sortParam] : 'vehicle_no';
    const sortDir = url.searchParams.get('dir') === 'desc' ? 'DESC' : 'ASC';
    const orderBy = sortCol === 'vehicle_no'
      ? `vehicle_no ${sortDir}`
      : `${sortCol} ${sortDir}, vehicle_no ASC`;

    const pool = await getReadPool();

    // Build filter conditions with fixed parameter names
    // Both data and count queries share the same names
    const conditions: string[] = [];
    interface FilterParam {
      name: string;
      type: typeof sql.VarChar;
      size: number;
      value: string;
    }
    const filterParams: FilterParam[] = [];

    if (search) {
      filterParams.push({ name: 'pSearch', type: sql.VarChar, size: 100, value: `%${search}%` });
      conditions.push(`(vehicle_no LIKE @pSearch OR model LIKE @pSearch OR customer_name LIKE @pSearch OR cce_customer LIKE @pSearch)`);
    }
    if (vehicleType) {
      filterParams.push({ name: 'pVtype', type: sql.VarChar, size: 50, value: vehicleType });
      conditions.push(`vehicle_type = @pVtype`);
    }
    if (cce) {
      filterParams.push({ name: 'pCce', type: sql.VarChar, size: 100, value: `%${cce}%` });
      conditions.push(`cce_customer LIKE @pCce`);
    }
    if (customer) {
      filterParams.push({ name: 'pCustomer', type: sql.VarChar, size: 200, value: customer });
      conditions.push(`customer_name = @pCustomer`);
    }
    if (excludeCustomer) {
      filterParams.push({ name: 'pExclCustomer', type: sql.VarChar, size: 200, value: excludeCustomer });
      conditions.push(`(customer_name IS NULL OR customer_name <> @pExclCustomer)`);
    }
    if (overdueFilter === 'servicing') {
      conditions.push(`servicing_overdue IN ('3.Servicing Due', '4.Overdue')`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // Apply shared filter params to both requests
    const req = pool.request();
    const countReq = pool.request();
    for (const fp of filterParams) {
      req.input(fp.name, fp.type(fp.size), fp.value);
      countReq.input(fp.name, fp.type(fp.size), fp.value);
    }

    const [dataResult, countResult] = await Promise.all([
      req.query(`
        SELECT *
        FROM fc_fleet_listing
        ${where}
        ORDER BY ${orderBy}
        OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY
      `),
      countReq.query(`SELECT COUNT(*) AS total FROM fc_fleet_listing ${where}`),
    ]);

    const total = countResult.recordset[0]?.total || 0;

    // Derive the live "Workshop" value from the active workshop job so it appears
    // on the Operations card automatically when a vehicle is checked in. Falls back
    // to the manually-entered fc_fleet_listing.workshop when no active job exists.
    const vehicleNos = dataResult.recordset
      .map((r: Record<string, unknown>) => r.vehicle_no)
      .filter((vn: unknown): vn is string => typeof vn === 'string' && vn.length > 0);

    const activeWorkshopByVehicle = new Map<string, string>();
    if (vehicleNos.length > 0) {
      const wsReq = pool.request();
      const inParams = vehicleNos.map((vn: string, i: number) => {
        const p = `wsv${i}`;
        wsReq.input(p, sql.VarChar(50), vn);
        return `@${p}`;
      });
      const wsResult = await wsReq.query(`
        SELECT v.vehicle_number AS vehicle_no, w.workshop_name
        FROM workshop_jobs w
        INNER JOIN vehicles v ON v.id = w.vehicle_id
        WHERE v.vehicle_number IN (${inParams.join(', ')})
          AND w.status NOT IN ('COMPLETED', 'CANCELLED')
          AND w.checked_in_at = (
            SELECT MAX(w2.checked_in_at) FROM workshop_jobs w2
            WHERE w2.vehicle_id = w.vehicle_id AND w2.status NOT IN ('COMPLETED', 'CANCELLED')
          )
      `);
      for (const row of wsResult.recordset as Array<Record<string, unknown>>) {
        const vn = row.vehicle_no;
        const name = row.workshop_name;
        if (typeof vn === 'string' && typeof name === 'string' && name.length > 0) {
          activeWorkshopByVehicle.set(vn, name);
        }
      }
    }

    const data = dataResult.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicleNumber: r.vehicle_no,
      customerName: r.customer_name,
      model: r.model,
      cceOwner: r.cce_customer,
      backupCce: r.backup_cce,
      salesman: r.salesman,
      workshop: activeWorkshopByVehicle.get(r.vehicle_no as string) ?? r.workshop,
      accidentTo: r.accident_to,
      towingVendor: r.towing_vendor,
      towPhone: r.tow_phone,
      vehicleType: r.vehicle_type,
      regDate: r.reg_date,
      contractEndDate: r.contract_end_date,
      avpDueDate: r.avp_due_date,
      ltaOpenDate: r.lta_open_date,
      ltaDueDate: r.lta_due_date,
      servicingIntervalMonths: r.servicing_interval_months,
      servicingIntervalKm: r.servicing_interval_km,
      avpDaysToDue: r.avp_days_to_due,
      ltaDaysToDue: r.lta_days_to_due,
      ltaArranged: r.lta_arranged,
      servicingDaysToDue: r.servicing_days_to_due,
      servicingOverdue: r.servicing_overdue,
      servicingCannotMiss: r.servicing_cannot_miss,
      dpsFmp: r.dps_fmp,
      noReplClause: r.no_repl_clause,
      lastServicingDate: r.last_servicing_date,
      lastServicingMileage: r.last_servicing_mileage,
      nextServicingDate: r.next_servicing_date,
      nextServicingMileage: r.next_servicing_mileage,
      servicingAppBooked: r.servicing_app_booked,
      // Provenance of the last-servicing figures (PATCH /api/fleet/[id]/servicing).
      lastServicingSource: r.last_servicing_source,
      lastServicingEditedAt: r.last_servicing_edited_at,
      lastServicingEditedBy: r.last_servicing_edited_by,
      lastServicingEditReason: r.last_servicing_edit_reason,
      vehicleRecall: r.vehicle_recall,
      vepInstall: r.vep_install,
      picContract: r.pic_contract,
      coeEnd: r.coe_end,
      accidentRepair: r.accident_repair,
      withCarTrack: r.with_car_track,
      warrantyRemarks: r.warranty_remarks,
      remarks1: r.remarks_1,
      remarks2: r.remarks_2,
      userRemarks: r.user_remarks,
      keyRemote: r.key_remote,
      keyManual: r.key_manual,
      keyPressRemote: r.key_press_remote,
      keyPressManual: r.key_press_manual,
      keysTotal: r.keys_total,
      keysHanded: r.keys_handed,
      datePassKey: r.date_pass_key,
      dateReturnKey: r.date_return_key,
      keyRemarks: r.key_remarks,
      keysMissing: Boolean(r.keys_missing),
      obuInstallBy: r.obu_install_by,
      obuNumber: r.obu_number,
      fuelType: r.fuel_type,
      servicingDueMonth: r.servicing_due_month,
      servicingDueYear: r.servicing_due_year,
      workWeek: r.work_week,
      typeOfVehicle: r.type_of_vehicle,
      ageOfVehicle: r.age_of_vehicle,
      transportCharges: r.transport_charges,
      regYear: r.reg_year,
      contractStartDate: r.contract_start_date,
    }));

    return NextResponse.json({
      success: true,
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

// ── POST /api/fleet — create a new fleet-listing vehicle ───────────────────

/** Mirror of the fabric-sync `vehicles.id` generator (src/server/fabric/sync.ts). */
function newVehicleId(): string {
  const ts = Date.now().toString(36);
  const rand = randomBytes(8).toString('hex');
  return `c${ts}${rand}`;
}

// fc_fleet_listing stores dates as ISO text (see fleetListingImport.ts).
const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates must be in yyyy-mm-dd format')
  .optional();

// Max lengths match the fleet upload importer's COLUMN_SQL bindings.
const createFleetSchema = z.object({
  vehicleNo: z
    .string()
    .trim()
    .min(1, 'Vehicle number is required')
    .max(50)
    .transform((v) => v.toUpperCase()),
  customerName: z.string().trim().max(500).optional(),
  model: z.string().trim().max(255).optional(),
  vehicleType: z.string().trim().max(50).optional(),
  typeOfVehicle: z.string().trim().max(100).optional(),
  workshop: z.string().trim().max(255).optional(),
  salesman: z.string().trim().max(100).optional(),
  cceCustomer: z.string().trim().max(255).optional(),
  backupCce: z.string().trim().max(255).optional(),
  userRemarks: z.string().trim().max(2000).optional(),
  regDate: isoDate,
  contractStartDate: isoDate,
  contractEndDate: isoDate,
});

export async function POST(request: NextRequest) {
  try {
    // Settings → Access Control "Create" grant; falls back to the pre-v2 role
    // allowlist until the policy marker is seeded.
    const user = await requireModuleCreate(request, 'fleet-listing', {
      legacyRoles: ['super_admin', 'branch_manager'],
    });

    const parsed = createFleetSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const d = parsed.data;
    const plate = d.vehicleNo;

    const pool = await getPool();

    // Standardize people fields to roster spellings — same helpers as the
    // fleet Excel upload (fc_cce_users / fc_salespersons are canonical).
    const [cceNorm, salesmanNorm] = await Promise.all([
      loadCceNormalizer(pool),
      loadSalesmanNormalizer(pool),
    ]);
    const cceCustomer = cceNorm(orNull(d.cceCustomer));
    const backupCce = cceNorm(orNull(d.backupCce));
    const salesman = salesmanNorm(orNull(d.salesman));

    // fc_fleet_listing is keyed by plate (id = vehicle_no).
    const dupe = await pool.request()
      .input('plate', sql.NVarChar(100), plate)
      .query('SELECT TOP 1 id FROM fc_fleet_listing WHERE UPPER(id) = @plate');
    if (dupe.recordset.length > 0) {
      return NextResponse.json(
        { success: false, error: `${plate} already exists in the Fleet Listing` },
        { status: 409 },
      );
    }

    await pool.request()
      .input('id', sql.NVarChar(100), plate)
      .input('vehicleNo', sql.NVarChar(50), plate)
      .input('customerName', sql.NVarChar(500), orNull(d.customerName))
      .input('model', sql.NVarChar(255), orNull(d.model))
      .input('vehicleType', sql.NVarChar(50), orNull(d.vehicleType))
      .input('typeOfVehicle', sql.NVarChar(100), orNull(d.typeOfVehicle))
      .input('workshop', sql.NVarChar(255), orNull(d.workshop))
      .input('salesman', sql.NVarChar(100), salesman)
      .input('cceCustomer', sql.NVarChar(255), cceCustomer)
      .input('backupCce', sql.NVarChar(255), backupCce)
      .input('userRemarks', sql.NVarChar(2000), orNull(d.userRemarks))
      .input('regDate', sql.NVarChar(100), orNull(d.regDate))
      .input('contractStartDate', sql.NVarChar(100), orNull(d.contractStartDate))
      .input('contractEndDate', sql.NVarChar(100), orNull(d.contractEndDate))
      .query(`
        INSERT INTO fc_fleet_listing (
          id, vehicle_no, customer_name, model, vehicle_type, type_of_vehicle,
          workshop, salesman, cce_customer, backup_cce, user_remarks,
          reg_date, contract_start_date, contract_end_date,
          created_at, updated_at
        ) VALUES (
          @id, @vehicleNo, @customerName, @model, @vehicleType, @typeOfVehicle,
          @workshop, @salesman, @cceCustomer, @backupCce, @userRemarks,
          @regDate, @contractStartDate, @contractEndDate,
          GETDATE(), GETDATE()
        )
      `);

    // Dual vehicle master: ensure a canonical `vehicles` row exists so
    // Command Center / Workshop / mobile see the new unit (see
    // docs/fleet-cascade-map.md). Column shape mirrors
    // scripts/seed-vehicles-from-fleet.ts.
    const veh = await pool.request()
      .input('vn', sql.NVarChar(50), plate)
      .query('SELECT TOP 1 id FROM vehicles WHERE UPPER(vehicle_number) = @vn');
    if (veh.recordset.length === 0) {
      const vehicleId = newVehicleId();
      await pool.request()
        .input('id', sql.NVarChar(100), vehicleId)
        .input('vn', sql.NVarChar(50), plate)
        .input('model', sql.NVarChar(255), orNull(d.model) ?? 'UNKNOWN')
        .input('vehicleType', sql.NVarChar(50), orNull(d.vehicleType))
        .input('customerName', sql.NVarChar(500), orNull(d.customerName))
        .input('cceOwner', sql.NVarChar(255), cceCustomer)
        .input('backupOwner', sql.NVarChar(255), backupCce)
        .input('src', sql.NVarChar(32), 'fleet_listing')
        .query(`
          INSERT INTO vehicles (
            id, vehicle_number, model, vehicle_type, customer_name,
            cce_owner, backup_owner, fleet_source, created_at, updated_at
          ) VALUES (
            @id, @vn, @model, @vehicleType, @customerName,
            @cceOwner, @backupOwner, @src, GETDATE(), GETDATE()
          )
        `);

      // Initial canonical status — previousCode is null on a fresh vehicles
      // row so no transition validation applies. Best-effort: creation must
      // succeed even if the status cascade fails.
      try {
        await changeVehicleStatus({
          vehicleId,
          newCode: 'AVAILABLE',
          source: 'FLEET_LISTING',
          actorUserId: user.userId,
        });
      } catch (statusErr) {
        console.error('[fleet POST] initial status cascade failed:', statusErr);
      }
    }

    return NextResponse.json({ success: true, data: { id: plate } }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[fleet POST]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

// PATCH for inline editing
const EDITABLE_FIELDS: Record<string, string> = {
  cceOwner: 'cce_customer',
  backupCce: 'backup_cce',
  workshop: 'workshop',
  accidentTo: 'accident_to',
  towingVendor: 'towing_vendor',
  towPhone: 'tow_phone',
  vepInstall: 'vep_install',
  remarks1: 'remarks_1',
  remarks2: 'remarks_2',
  userRemarks: 'user_remarks',
  servicingCannotMiss: 'servicing_cannot_miss',
  dpsFmp: 'dps_fmp',
  picContract: 'pic_contract',
  warrantyRemarks: 'warranty_remarks',
  transportCharges: 'transport_charges',
  accidentRepair: 'accident_repair',
  ltaArranged: 'lta_arranged',
  ltaOpenDate: 'lta_open_date',
  ltaDueDate: 'lta_due_date',
  avpDueDate: 'avp_due_date',
  servicingAppBooked: 'servicing_app_booked',
  keysTotal: 'keys_total',
  keysHanded: 'keys_handed',
  datePassKey: 'date_pass_key',
  dateReturnKey: 'date_return_key',
  keyRemarks: 'key_remarks',
  keysMissing: 'keys_missing',
};

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json();
    const { id, ...rawFields } = body;
    if (!id) return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });

    // Filter fields by role permissions
    const { allowed: fields, denied } = await filterEditableFields(rolesOf(user), 'fleet-listing', rawFields, EDITABLE_FIELDS);
    if (denied.length > 0 && Object.keys(fields).length === 0) {
      return NextResponse.json({ success: false, error: `No permission to edit: ${denied.join(', ')}` }, { status: 403 });
    }

    const pool = await getPool();
    const req = pool.request();
    req.input('id', sql.VarChar(100), id);

    // Keys revamp — numeric/date/bit cols need null-on-empty + typed binding.
    const INT_KEYS = new Set(['keysTotal', 'keysHanded']);
    const DATE_KEYS = new Set(['datePassKey', 'dateReturnKey']);
    const BIT_KEYS = new Set(['keysMissing']);

    const setClauses: string[] = [];
    let pi = 0;
    for (const [key, value] of Object.entries(fields)) {
      const col = EDITABLE_FIELDS[key];
      if (!col) continue;
      const p = `p${pi++}`;
      setClauses.push(`${col} = @${p}`);

      const raw = value == null ? null : String(value).trim();
      const isEmpty = raw === null || raw === '';

      if (INT_KEYS.has(key)) {
        const n = isEmpty ? null : parseInt(raw, 10);
        req.input(p, sql.Int, Number.isFinite(n as number) ? (n as number) : null);
      } else if (DATE_KEYS.has(key)) {
        req.input(p, sql.Date, isEmpty ? null : raw);
      } else if (BIT_KEYS.has(key)) {
        req.input(p, sql.Bit, isEmpty ? 0 : raw === '1' || raw === 'true');
      } else {
        req.input(p, sql.NVarChar, isEmpty ? null : raw);
      }
    }

    if (setClauses.length === 0) return NextResponse.json({ success: false, error: 'No valid fields' }, { status: 400 });
    setClauses.push('updated_at = GETDATE()');

    await req.query(`UPDATE fc_fleet_listing SET ${setClauses.join(', ')} WHERE id = @id`);
    logPatchAudit(user, 'fleet-listing', 'fc_fleet_listing', id, fields, EDITABLE_FIELDS);

    const row = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query('SELECT * FROM fc_fleet_listing WHERE id = @id');

    // Reverse sync: if the Workshop field was edited, reflect it on the Workshop tracker.
    if (Object.prototype.hasOwnProperty.call(fields, 'workshop')) {
      const vehicleNo = row.recordset[0]?.vehicle_no as string | undefined;
      if (vehicleNo) {
        const raw = fields.workshop;
        const workshopName = raw == null ? '' : String(raw).trim();
        try {
          await syncWorkshopJobFromOperations(vehicleNo, workshopName, user.userId);
        } catch (err) {
          console.warn('Operations → Workshop sync failed:', err);
        }
      }
    }

    // Cascade to the `vehicles` master so Command Center / Workshop / mobile stay
    // consistent with Fleet Listing. Only the fields shared with vehicles are
    // mirrored: cceOwner→cce_owner, backupCce→backup_owner, customer→customer_name,
    // model→model. No-op if the vehicles row doesn't exist (don't error).
    const vehicleSetClauses: string[] = [];
    const vehicleSyncReq = pool.request();
    let vsi = 0;
    for (const [key, col] of Object.entries(VEHICLE_SYNC_COLS)) {
      if (!Object.prototype.hasOwnProperty.call(fields, key)) continue;
      const p = `v${vsi++}`;
      vehicleSetClauses.push(`${col} = @${p}`);
      const raw = fields[key] == null ? null : String(fields[key]).trim();
      vehicleSyncReq.input(p, sql.NVarChar, raw === null || raw === '' ? null : raw);
    }
    if (vehicleSetClauses.length > 0) {
      const vehicleNo = row.recordset[0]?.vehicle_no as string | undefined;
      if (vehicleNo) {
        try {
          await vehicleSyncReq
            .input('vehicleNo', sql.NVarChar, vehicleNo)
            .query(
              `UPDATE vehicles SET ${vehicleSetClauses.join(', ')}, updated_at = GETDATE() WHERE vehicle_number = @vehicleNo`,
            );
        } catch (err) {
          console.error('Fleet → vehicles master sync failed:', err);
        }
      }
    }

    return NextResponse.json({ success: true, data: row.recordset[0] });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
