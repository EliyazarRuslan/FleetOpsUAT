import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';
import { filterEditableFields } from '@/server/fieldPermissions';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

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
};

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json();
    const { id, ...rawFields } = body;
    if (!id) return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 });

    // Filter fields by role permissions
    const { allowed: fields, denied } = await filterEditableFields(user.role, 'accidents', rawFields, EDITABLE_FIELDS);
    if (denied.length > 0 && Object.keys(fields).length === 0) {
      return NextResponse.json({ success: false, error: `No permission to edit: ${denied.join(', ')}` }, { status: 403 });
    }

    const setClauses: string[] = [];
    const pool = await getPool();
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

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json();
    const { vehicleNumber, section, ...fields } = body;
    if (!vehicleNumber) return NextResponse.json({ success: false, error: 'vehicleNumber required' }, { status: 400 });

    const pool = await getPool();
    const id = `c${Date.now().toString(36)}${require('crypto').randomBytes(8).toString('hex')}`;

    const columns = ['id', 'vehicle_number', 'section'];
    const values = ['@id', '@vn', '@sec'];
    const req = pool.request();
    req.input('id', sql.VarChar(100), id);
    req.input('vn', sql.VarChar(50), vehicleNumber);
    req.input('sec', sql.NVarChar, section || 'Active Backlog');

    // Try to find vehicle_id
    const vehResult = await pool.request().input('vn', sql.VarChar(50), vehicleNumber)
      .query('SELECT id FROM vehicles WHERE vehicle_number = @vn');
    if (vehResult.recordset[0]) {
      columns.push('vehicle_id');
      values.push('@vid');
      req.input('vid', sql.VarChar(100), vehResult.recordset[0].id);
    }

    let pi = 0;
    for (const [key, value] of Object.entries(fields)) {
      const col = EDITABLE_FIELDS[key];
      if (!col || !value) continue;
      const p = `p${pi++}`;
      columns.push(col);
      values.push(`@${p}`);
      req.input(p, sql.NVarChar, String(value));
    }

    await req.query(`INSERT INTO fc_accident_cases (${columns.join(', ')}) VALUES (${values.join(', ')})`);
    return NextResponse.json({ success: true, data: { id } }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
