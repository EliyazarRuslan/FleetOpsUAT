import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT t.id, t.vehicle_number, t.customer, t.avp_due_date, t.days_to_due,
             t.veta_install_date, t.cce, t.action, t.remarks, v.model
      FROM fc_avp_records t
      LEFT JOIN vehicles v ON v.id = t.vehicle_id
      ORDER BY t.id
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicle: r.vehicle_number,
      customer: r.customer,
      avpDue: r.avp_due_date,
      daysTodue: r.days_to_due,
      vetaInstall: r.veta_install_date,
      cce: r.cce,
      action: r.action,
      model: r.model,
      remarks: r.remarks,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

const EDITABLE_FIELDS: Record<string, string> = {
  customer: 'customer',
  avpDue: 'avp_due_date',
  daysTodue: 'days_to_due',
  vetaInstall: 'veta_install_date',
  cce: 'cce',
  action: 'action',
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
      req.input(paramName, sql.NVarChar, value);
    }

    if (setClauses.length === 0) {
      return NextResponse.json({ success: false, error: 'No valid fields to update' }, { status: 400 });
    }

    setClauses.push('updated_at = GETDATE()');
    await req.query(`UPDATE fc_avp_records SET ${setClauses.join(', ')} WHERE id = @id`);

    const row = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`
        SELECT t.id, t.vehicle_number, t.customer, t.avp_due_date, t.days_to_due,
               t.veta_install_date, t.cce, t.action, t.remarks, v.model
        FROM fc_avp_records t
        LEFT JOIN vehicles v ON v.id = t.vehicle_id
        WHERE t.id = @id
      `);

    // Cascade: AVP → fleet listing avp_due_date, avp_days_to_due
    const updated = row.recordset[0];
    if (updated?.vehicle_number) {
      await pool.request()
        .input('vn', sql.VarChar(50), updated.vehicle_number)
        .input('due', sql.NVarChar, updated.avp_due_date || null)
        .input('days', sql.NVarChar, updated.days_to_due != null ? String(updated.days_to_due) : null)
        .query(`UPDATE fc_fleet_listing SET avp_due_date = @due, avp_days_to_due = @days, updated_at = GETDATE() WHERE vehicle_no = @vn`);
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
