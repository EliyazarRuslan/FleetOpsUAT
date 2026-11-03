import { rolesOf } from '@/types/auth';
import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { AuthError, getUserFromRequest, requireRole } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';
import { VEHICLE_PLATE_MESSAGE, parseVehiclePlate } from '@/lib/vehiclePlate';
import { filterEditableFields, canViewModule, canCreateInModule } from '@/server/fieldPermissions';
import { findActiveWorkshopJob } from '@/server/workshop/findActiveWorkshopJob';
import { ACCIDENT_ROLES, requireAccidentActions } from '@/server/accidents/lifecyclePermissions';
import { sectionMoveActions } from '@/lib/accidentCases';
import { linkIncidentWorkshopJob, syncIncidentStatus } from '@/server/accidents/statusSync';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'accidents'))) {
      return NextResponse.json({ success: false, error: 'No permission to view accident cases' }, { status: 403 });
    }

    const pool = await getReadPool();
    const result = await pool.request().query(`SELECT * FROM fc_accident_cases ORDER BY section, vehicle_number`);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicleNumber: r.vehicle_number,
      section: r.section,
      sn: r.sn,
      accidentNo: r.mx_accident_no,
      orderId: r.order_id,
      dateOfAccident: r.date_of_accident,
      reportingDate: r.reporting_date,
      cce: r.cce,
      claimType: r.claim_type,
      description: r.description,
      excessAmount: r.excess_amount,
      cxInvoiceNo: r.cx_invoice_no,
      undertakingLetter: r.undertaking_letter,
      repairRemarks: r.repair_remarks,
      actionFollowUp: r.action_follow_up,
      remarks: r.remarks,
      workshop: r.workshop,
      estReady: r.est_ready_date,
      estNoDays: r.est_no_of_days,
      dateInWs: r.date_in_ws_raw,
      daysInWs: r.days_in_workshop,
      dateReturn: r.date_return_raw,
      noRplDays: r.no_of_rpl_days,
      reasonLongRepair: r.reason_long_repair,
      tpInsurance: r.tp_insurance,
      surveyorGivenDay: r.surveyor_given_day,
      towingClaimTp: r.towing_claim_tp,
      driverUser: r.driver_user,
      customer: r.customer,
      currentCustomer: r.current_customer,
      sale: r.sale,
      saleCode: r.sale_code,
      nextSvcDate: r.next_svc_date,
      servicingDaysToDue: r.servicing_days_to_due,
      vehicleType: r.vehicle_type,
      tmExcess: r.tm_excess,
      customerOdExcess: r.customer_od_excess,
      customerTpExcess: r.customer_tp_excess,
      mxStatus: r.mx_status,
      mxAccExcessCustomer: r.mx_acc_excess_customer,
      mxOdExcess: r.mx_od_excess,
      mxTpExcess: r.mx_tp_excess,
      malaysiaExcess: r.malaysia_excess,
      windscreenExcess: r.windscreen_excess,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const EDITABLE_FIELDS: Record<string, string> = {
  cce: 'cce',
  claimType: 'claim_type',
  description: 'description',
  workshop: 'workshop',
  estReady: 'est_ready_date',
  remarks: 'remarks',
  mxStatus: 'mx_status',
  excessAmount: 'excess_amount',
  cxInvoiceNo: 'cx_invoice_no',
  undertakingLetter: 'undertaking_letter',
  repairRemarks: 'repair_remarks',
  actionFollowUp: 'action_follow_up',
  reasonLongRepair: 'reason_long_repair',
  tpInsurance: 'tp_insurance',
  surveyorGivenDay: 'surveyor_given_day',
  towingClaimTp: 'towing_claim_tp',
  tmExcess: 'tm_excess',
  customerOdExcess: 'customer_od_excess',
  customerTpExcess: 'customer_tp_excess',
  section: 'section',
  // Fields captured on create from vehicle lookup
  salesperson: 'sale_code',
  customer: 'current_customer',
  customerCode: 'customer',
  thirdPartyExcess: 'customer_tp_excess',
  odExcess: 'customer_od_excess',
  malaysiaExcess: 'malaysia_excess',
  windscreenExcess: 'windscreen_excess',
};

// Numeric columns — POST will parse these values to numbers and insert NULL on parse failure.
const NUMERIC_COLUMNS = new Set<string>([
  'customer_tp_excess',
  'customer_od_excess',
  'malaysia_excess',
  'windscreen_excess',
  'tm_excess',
  'excess_amount',
]);

type WritePool = Awaited<ReturnType<typeof getPool>>;

/**
 * One active workshop job per vehicle (see findActiveWorkshopJob): when the
 * vehicle already has any non-terminal job — whatever its status or workshop —
 * reuse it instead of opening a second row on /workshop. Returns the created
 * or reused job id (null when the plate has no vehicles row) so an incident
 * case can record it in workshop_job_id.
 */
async function ensureAccidentWorkshopJob(pool: WritePool, updated: Record<string, unknown>, caseId: string): Promise<string | null> {
  const workshopNameRaw = updated.workshop != null ? String(updated.workshop).trim() : '';
  const workshopName = workshopNameRaw.length > 0 ? workshopNameRaw : 'Unassigned';
  const mxAccidentNo = updated.mx_accident_no != null ? String(updated.mx_accident_no) : '';
  const notes = `Moved from Accidents — case ${mxAccidentNo || caseId}`;

  const vehLookup = await pool.request()
    .input('vn', sql.VarChar(50), String(updated.vehicle_number))
    .query('SELECT id FROM vehicles WHERE vehicle_number = @vn');
  const vehicleId = vehLookup.recordset[0]?.id;
  if (!vehicleId) return null;

  const active = await findActiveWorkshopJob(String(vehicleId));
  if (active) return active.id;

  const wsJobId = `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
  await pool.request()
    .input('id', sql.VarChar(100), wsJobId)
    .input('vid', sql.VarChar(100), vehicleId)
    .input('wsName', sql.NVarChar(255), workshopName)
    .input('repair', sql.NVarChar(50), 'ACCIDENT_REPAIR')
    .input('status', sql.NVarChar(32), 'CHECK_IN')
    .input('notes', sql.NVarChar(1000), notes)
    .query(`
      INSERT INTO workshop_jobs
        (id, vehicle_id, workshop_name, repair_type, status, notes,
         created_at, updated_at, checked_in_at)
      VALUES
        (@id, @vid, @wsName, @repair, @status, @notes,
         GETDATE(), GETDATE(), GETDATE())
    `);
  return wsJobId;
}

export async function PATCH(request: NextRequest) {
  try {
    // Same gate as PATCH /api/accidents — this route used to admit any
    // signed-in user and save the permitted subset of a partly denied edit.
    const user = await requireRole(request, ACCIDENT_ROLES);

    const body = await request.json().catch(() => null);
    // Values are bound as NVARCHAR below, as before; only `id` is checked here.
    const { id, ...rawFields } = (body ?? {}) as { id?: unknown } & Record<string, string>;
    if (typeof id !== 'string' || !id.trim() || id.length > 100) {
      return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 });
    }

    // Capture incoming section value (used below to trigger workshop_jobs side effect)
    const incomingSection = rawFields.section != null ? String(rawFields.section) : undefined;

    // Filter fields by role permissions — strict: any denied field rejects the PATCH.
    const { allowed: fields, denied } = await filterEditableFields(rolesOf(user), 'accidents', rawFields, EDITABLE_FIELDS);
    if (denied.length > 0) {
      return NextResponse.json({ success: false, error: `No permission to edit: ${denied.join(', ')}` }, { status: 403 });
    }

    const pool = await getPool();

    // A raw group write that crosses the lifecycle (e.g. straight to MX
    // Closed) needs the same catalog action as the /accidents buttons.
    if (incomingSection !== undefined) {
      const current = await pool.request()
        .input('id', sql.VarChar(100), id)
        .query('SELECT section FROM fc_accident_cases WHERE id = @id');
      const found = current.recordset[0] as { section: string | null } | undefined;
      if (!found) return NextResponse.json({ success: false, error: 'Row not found' }, { status: 404 });
      await requireAccidentActions(user, sectionMoveActions(found.section ?? null, incomingSection));
    }

    const setClauses: string[] = [];
    const req = pool.request();
    req.input('id', sql.VarChar(100), id);

    let paramIndex = 0;
    for (const [key, value] of Object.entries(fields)) {
      const column = EDITABLE_FIELDS[key];
      if (!column) continue;
      const paramName = `p${paramIndex++}`;
      setClauses.push(`${column} = @${paramName}`);
      req.input(paramName, sql.NVarChar, value == null ? null : String(value));
    }

    if (setClauses.length === 0) return NextResponse.json({ success: false, error: 'No valid fields to update' }, { status: 400 });

    setClauses.push('updated_at = GETDATE()');

    await req.query(`UPDATE fc_accident_cases SET ${setClauses.join(', ')} WHERE id = @id`);
    logPatchAudit(user, 'accidents', 'fc_accident_cases', id, fields, EDITABLE_FIELDS);

    const row = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`
        SELECT id, vehicle_number, mx_accident_no, cce, claim_type, description,
               workshop, days_in_workshop, est_ready_date, date_of_accident,
               customer, remarks, mx_status, order_id, reporting_date,
               excess_amount, action_follow_up, repair_remarks, created_at, updated_at
        FROM fc_accident_cases WHERE id = @id
      `);

    // Cascade to fleet listing: sync accident_repair for this vehicle
    const updated = row.recordset[0];
    if (updated?.vehicle_number) {
      const vn = String(updated.vehicle_number);
      // Build summary: action_follow_up or remarks from latest accident
      const summary = await pool.request()
        .input('vn', sql.VarChar(50), vn)
        .query(`
          SELECT TOP 1 COALESCE(NULLIF(action_follow_up,''), NULLIF(remarks,''), 'Accident case') AS summary
          FROM fc_accident_cases
          WHERE vehicle_number = @vn
          ORDER BY updated_at DESC
        `);
      const accidentRepair = summary.recordset[0]?.summary || '';
      await pool.request()
        .input('vn', sql.VarChar(50), vn)
        .input('val', sql.NVarChar, accidentRepair)
        .query(`UPDATE fc_fleet_listing SET accident_repair = @val, updated_at = GETDATE() WHERE vehicle_no = @vn`);
    }

    // Incident cases (status NOT NULL) follow the group write (a repaired
    // group takes a case at most to QC — group moves never close one); legacy
    // rows and a pre-M1 database are left alone. A failure is logged and
    // reported as `statusSync: 'failed'`; the edit stands.
    let statusSyncFailed = false;
    if (incomingSection !== undefined) {
      await syncIncidentStatus(id, { userId: user.userId }, `Fleet Accidents group: ${incomingSection}`).catch((e) => {
        statusSyncFailed = true;
        console.error('[fleet accidents PATCH] incident status sync failed:', e);
      });
    }

    // Side effect: when an accident moves to 'In Workshop', ensure the vehicle
    // has a workshop job so the case surfaces on /workshop (an incident case
    // also records the job it went into). Non-blocking.
    if (incomingSection === 'In Workshop' && updated?.vehicle_number) {
      try {
        const jobId = await ensureAccidentWorkshopJob(pool, updated, String(id));
        if (jobId) await linkIncidentWorkshopJob(id, jobId);
      } catch (err) {
        console.warn('Workshop job creation failed:', err);
      }
    }

    return NextResponse.json({ success: true, data: updated, ...(statusSyncFailed ? { statusSync: 'failed' } : {}) });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    // Honors the Settings → Read & Write Access "Create" toggle (default
    // allow) — this POST previously had no gate at all.
    if (!(await canCreateInModule(rolesOf(user), 'accidents'))) {
      return NextResponse.json({ success: false, error: 'No permission to create accident cases' }, { status: 403 });
    }

    const body = await request.json();
    const { vehicleNumber, section, ...fields } = body;
    if (!vehicleNumber) return NextResponse.json({ success: false, error: 'vehicleNumber required' }, { status: 400 });
    const plate = parseVehiclePlate(vehicleNumber);
    if (!plate) return NextResponse.json({ success: false, error: VEHICLE_PLATE_MESSAGE }, { status: 400 });

    const pool = await getPool();

    const id = `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;

    const columns = ['id', 'vehicle_number', 'section'];
    const values = ['@id', '@vn', '@sec'];
    const req = pool.request();
    req.input('id', sql.VarChar(100), id);
    req.input('vn', sql.VarChar(50), plate);
    req.input('sec', sql.NVarChar, section || 'Active Backlog');

    // Try to find vehicle_id
    const vehResult = await pool.request().input('vn', sql.VarChar(50), plate)
      .query('SELECT id FROM vehicles WHERE vehicle_number = @vn');
    if (vehResult.recordset[0]) {
      columns.push('vehicle_id');
      values.push('@vid');
      req.input('vid', sql.VarChar(100), vehResult.recordset[0].id);
    }

    // Track which DB columns we have already bound so duplicates in the
    // payload (e.g. thirdPartyExcess and customerTpExcess both mapping to
    // customer_tp_excess) don't produce duplicate SQL columns.
    const usedColumns = new Set<string>(columns);

    let pi = 0;
    for (const [key, value] of Object.entries(fields)) {
      const col = EDITABLE_FIELDS[key];
      if (!col) continue;
      if (usedColumns.has(col)) continue;
      if (value === undefined || value === null || value === '') continue;

      const p = `p${pi++}`;
      columns.push(col);
      values.push(`@${p}`);
      usedColumns.add(col);

      if (NUMERIC_COLUMNS.has(col)) {
        const parsed = typeof value === 'number' ? value : Number(String(value).replace(/[$,\s]/g, ''));
        if (Number.isFinite(parsed)) {
          req.input(p, sql.Decimal(12, 2), parsed);
        } else {
          req.input(p, sql.Decimal(12, 2), null);
        }
      } else {
        req.input(p, sql.NVarChar, String(value));
      }
    }

    await req.query(`INSERT INTO fc_accident_cases (${columns.join(', ')}) VALUES (${values.join(', ')})`);
    return NextResponse.json({ success: true, data: { id } }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
