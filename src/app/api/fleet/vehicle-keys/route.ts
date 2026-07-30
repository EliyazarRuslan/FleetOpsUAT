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
    if (!(await canViewModule(rolesOf(user), 'vehicle-keys'))) {
      return NextResponse.json({ success: false, error: 'No access to Vehicle Keys' }, { status: 403 });
    }

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT t.id, t.vehicle_number, t.remote_key, t.manual_key,
             t.digital_key, t.press_remote, t.press_manual,
             t.missing_key, t.remarks,
             v.customer_name AS customer
      FROM fc_vehicle_keys t
      LEFT JOIN fc_fleet_listing v ON v.vehicle_no = t.vehicle_number
      ORDER BY t.id
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicle: r.vehicle_number,
      customer: r.customer,
      remoteKey: r.remote_key,
      manualKey: r.manual_key,
      digitalKey: r.digital_key,
      pressRemote: r.press_remote,
      pressManual: r.press_manual,
      missingKey: r.missing_key,
      remarks: r.remarks,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const EDITABLE_FIELDS: Record<string, string> = {
  remoteKey: 'remote_key',
  manualKey: 'manual_key',
  digitalKey: 'digital_key',
  pressRemote: 'press_remote',
  pressManual: 'press_manual',
  missingKey: 'missing_key',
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
    const { allowed: fields, denied } = await filterEditableFields(rolesOf(user), 'vehicle-keys', rawFields, EDITABLE_FIELDS);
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

    await req.query(`UPDATE fc_vehicle_keys SET ${setClauses.join(', ')} WHERE id = @id`);
    logPatchAudit(user, 'vehicle-keys', 'fc_vehicle_keys', id, fields, EDITABLE_FIELDS);

    const row = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`
        SELECT t.id, t.vehicle_number, t.remote_key, t.manual_key,
               t.digital_key, t.press_remote, t.press_manual,
               t.missing_key, t.remarks, t.created_at, t.updated_at,
               v.customer_name AS customer
        FROM fc_vehicle_keys t
        LEFT JOIN fc_fleet_listing v ON v.vehicle_no = t.vehicle_number
        WHERE t.id = @id
      `);

    // Cascade: Vehicle Keys → fleet listing (key_remote, key_manual, key_press_remote, key_press_manual)
    const updated = row.recordset[0];
    if (updated?.vehicle_number) {
      await pool.request()
        .input('vn', sql.VarChar(50), updated.vehicle_number)
        .input('r', sql.NVarChar, updated.remote_key || null)
        .input('m', sql.NVarChar, updated.manual_key || null)
        .input('pr', sql.NVarChar, updated.press_remote || null)
        .input('pm', sql.NVarChar, updated.press_manual || null)
        .query(`UPDATE fc_fleet_listing SET key_remote = @r, key_manual = @m, key_press_remote = @pr, key_press_manual = @pm, updated_at = GETDATE() WHERE vehicle_no = @vn`);
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
