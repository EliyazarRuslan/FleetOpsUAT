import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';
import { filterEditableFields } from '@/server/fieldPermissions';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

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
    const SORTABLE: Record<string, string> = {
      vehicleNumber: 'vehicle_no',
      customerName: 'customer_name',
      model: 'model',
      cceOwner: 'cce_customer',
      backupCce: 'backup_cce',
      salesman: 'salesman',
      servicingOverdue: 'servicing_overdue',
    };
    const sortCol = SORTABLE[url.searchParams.get('sort') ?? ''] ?? 'vehicle_no';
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
    const data = dataResult.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicleNumber: r.vehicle_no,
      customerName: r.customer_name,
      model: r.model,
      cceOwner: r.cce_customer,
      backupCce: r.backup_cce,
      salesman: r.salesman,
      workshop: r.workshop,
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
    const { allowed: fields, denied } = await filterEditableFields(user.role, 'fleet-listing', rawFields, EDITABLE_FIELDS);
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

    return NextResponse.json({ success: true, data: row.recordset[0] });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
