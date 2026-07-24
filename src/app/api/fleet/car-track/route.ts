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
    if (!(await canViewModule(rolesOf(user), 'car-track'))) {
      return NextResponse.json({ success: false, error: 'No permission to view this module' }, { status: 403 });
    }

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT id, vehicle_number, company, contract_end, contract_state,
             client_name, anniversary_date, remarks
      FROM fc_car_track
      ORDER BY id
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicle: r.vehicle_number,
      company: r.company,
      contractEnd: r.contract_end,
      contractState: r.contract_state,
      clientName: r.client_name,
      anniversaryDate: r.anniversary_date,
      remarks: r.remarks,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

const EDITABLE_FIELDS: Record<string, string> = {
  company: 'company',
  contractEnd: 'contract_end',
  contractState: 'contract_state',
  clientName: 'client_name',
  anniversaryDate: 'anniversary_date',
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
    const { allowed: fields, denied } = await filterEditableFields(rolesOf(user), 'car-track', rawFields, EDITABLE_FIELDS);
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

    // fc_car_track has NO updated_at column
    await req.query(`UPDATE fc_car_track SET ${setClauses.join(', ')} WHERE id = @id`);
    logPatchAudit(user, 'car-track', 'fc_car_track', id, fields, EDITABLE_FIELDS);

    const row = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`
        SELECT id, vehicle_number, company, contract_end, contract_state,
               client_name, anniversary_date, remarks
        FROM fc_car_track WHERE id = @id
      `);

    // Cascade: Car Track → fleet listing (with_car_track = vehicle presence)
    const updated = row.recordset[0];
    if (updated?.vehicle_number) {
      const val = updated.company ? `${updated.company}` : null;
      await pool.request()
        .input('vn', sql.VarChar(50), updated.vehicle_number)
        .input('val', sql.NVarChar, val)
        .query(`UPDATE fc_fleet_listing SET with_car_track = @val, updated_at = GETDATE() WHERE vehicle_no = @vn`);
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
