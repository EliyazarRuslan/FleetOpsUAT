import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT t.id, t.vehicle_number, t.status, t.inspection_open_date,
             t.days_left, t.svc_days_left, t.inspection_due_date,
             t.road_tax_expiry, t.remarks, t.created_at, t.updated_at,
             v.model
      FROM fc_lta_inspections t
      LEFT JOIN vehicles v ON v.id = t.vehicle_id
      ORDER BY t.id
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicleNumber: r.vehicle_number,
      status: r.status,
      inspectionOpenDate: r.inspection_open_date,
      daysLeft: r.days_left,
      svcDaysLeft: r.svc_days_left,
      inspectionDueDate: r.inspection_due_date,
      roadTaxExpiry: r.road_tax_expiry,
      remarks: r.remarks,
      model: r.model,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const EDITABLE_FIELDS: Record<string, string> = {
  status: 'status',
  daysLeft: 'days_left',
  svcDaysLeft: 'svc_days_left',
  roadTaxExpiry: 'road_tax_expiry',
  remarks: 'remarks',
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

    await req.query(`UPDATE fc_lta_inspections SET ${setClauses.join(', ')} WHERE id = @id`);

    const row = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`
        SELECT t.id, t.vehicle_number, t.status, t.inspection_open_date,
               t.days_left, t.svc_days_left, t.inspection_due_date,
               t.road_tax_expiry, t.remarks, t.created_at, t.updated_at,
               v.model
        FROM fc_lta_inspections t
        LEFT JOIN vehicles v ON v.id = t.vehicle_id
        WHERE t.id = @id
      `);

    // Cascade: LTA → fleet listing (lta_open_date, lta_due_date, lta_days_to_due)
    const updated = row.recordset[0];
    if (updated?.vehicle_number) {
      await pool.request()
        .input('vn', sql.VarChar(50), updated.vehicle_number)
        .input('open', sql.NVarChar, updated.inspection_open_date ? new Date(updated.inspection_open_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' }) : null)
        .input('due', sql.NVarChar, updated.inspection_due_date ? new Date(updated.inspection_due_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' }) : null)
        .input('days', sql.NVarChar, updated.days_left != null ? String(updated.days_left) : null)
        .query(`UPDATE fc_fleet_listing SET lta_open_date = @open, lta_due_date = @due, lta_days_to_due = @days, updated_at = GETDATE() WHERE vehicle_no = @vn`);
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
