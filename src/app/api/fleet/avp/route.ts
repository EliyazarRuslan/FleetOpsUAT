import { rolesOf } from '@/types/auth';
import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';
import { filterEditableFields, canViewModule } from '@/server/fieldPermissions';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'avp'))) {
      return NextResponse.json({ success: false, error: 'No permission to view this module' }, { status: 403 });
    }

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT t.id, t.vehicle_number, t.customer, t.avp_due_date, t.days_to_due,
             t.veta_install_date, t.cce, t.action, t.remarks, v.model
      FROM fc_avp_records t
      LEFT JOIN fc_fleet_listing v ON v.vehicle_no = t.vehicle_number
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
    const { id, ...rawFields } = body;
    if (!id) return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 });

    // Filter fields by role permissions
    const { allowed: fields, denied } = await filterEditableFields(rolesOf(user), 'avp', rawFields, EDITABLE_FIELDS);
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
      req.input(paramName, sql.NVarChar, value);
    }

    if (setClauses.length === 0) {
      return NextResponse.json({ success: false, error: 'No valid fields to update' }, { status: 400 });
    }

    setClauses.push('updated_at = GETDATE()');
    await req.query(`UPDATE fc_avp_records SET ${setClauses.join(', ')} WHERE id = @id`);
    logPatchAudit(user, 'avp', 'fc_avp_records', id, fields, EDITABLE_FIELDS);

    const row = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`
        SELECT t.id, t.vehicle_number, t.customer, t.avp_due_date, t.days_to_due,
               t.veta_install_date, t.cce, t.action, t.remarks, v.model
        FROM fc_avp_records t
        LEFT JOIN fc_fleet_listing v ON v.vehicle_no = t.vehicle_number
        WHERE t.id = @id
      `);

    // Cascade: AVP → fleet listing (only non-null fields)
    const updated = row.recordset[0];
    if (updated?.vehicle_number) {
      const setClauses: string[] = [];
      const cascadeReq = pool.request().input('vn', sql.VarChar(50), updated.vehicle_number);
      if (updated.avp_due_date) { cascadeReq.input('due', sql.NVarChar, updated.avp_due_date); setClauses.push('avp_due_date = @due'); }
      if (updated.days_to_due != null) { cascadeReq.input('days', sql.NVarChar, String(updated.days_to_due)); setClauses.push('avp_days_to_due = @days'); }
      if (setClauses.length > 0) {
        setClauses.push('updated_at = GETDATE()');
        await cascadeReq.query(`UPDATE fc_fleet_listing SET ${setClauses.join(', ')} WHERE vehicle_no = @vn`);
      }
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
