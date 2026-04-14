import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT id, vehicle_number, mx_accident_no, cce, claim_type, description,
             workshop, days_in_workshop, est_ready_date, date_of_accident,
             customer, remarks, mx_status, order_id, reporting_date,
             excess_amount, action_follow_up, repair_remarks
      FROM fc_accident_cases
      ORDER BY id
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicleNumber: r.vehicle_number,
      accidentNo: r.mx_accident_no,
      cce: r.cce,
      claimType: r.claim_type,
      description: r.description,
      workshop: r.workshop,
      daysInWs: r.days_in_workshop,
      estReady: r.est_ready_date,
      dateOfAccident: r.date_of_accident,
      customer: r.customer,
      remarks: r.remarks,
      mxStatus: r.mx_status,
      orderId: r.order_id,
      reportingDate: r.reporting_date,
      excessAmount: r.excess_amount,
      actionFollowUp: r.action_follow_up,
      repairRemarks: r.repair_remarks,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const EDITABLE_FIELDS: Record<string, string> = {
  accidentNo: 'mx_accident_no',
  cce: 'cce',
  claimType: 'claim_type',
  description: 'description',
  workshop: 'workshop',
  daysInWs: 'days_in_workshop',
  estReady: 'est_ready_date',
  dateOfAccident: 'date_of_accident',
  customer: 'customer',
  remarks: 'remarks',
  mxStatus: 'mx_status',
  orderId: 'order_id',
  reportingDate: 'reporting_date',
  excessAmount: 'excess_amount',
  actionFollowUp: 'action_follow_up',
  repairRemarks: 'repair_remarks',
};

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json();
    const { id, ...fields } = body;
    if (!id) return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 });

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
