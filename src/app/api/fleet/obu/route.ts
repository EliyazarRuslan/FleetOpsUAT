import { rolesOf } from '@/types/auth';
import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';
import { filterEditableFields, canViewModule, canCreateInModule } from '@/server/fieldPermissions';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'obu'))) {
      return NextResponse.json({ success: false, error: 'No permission to view this module' }, { status: 403 });
    }

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT t.id, t.vehicle_number, t.obu_label, t.install_date,
             t.installed_by, t.location, t.sort_status, t.arrange_date,
             t.cash_card_received, v.model
      FROM fc_obu_records t
      LEFT JOIN fc_fleet_listing v ON v.vehicle_no = t.vehicle_number
      ORDER BY t.id
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicleNumber: r.vehicle_number,
      model: r.model,
      obuLabel: r.obu_label,
      installDate: r.install_date,
      installedBy: r.installed_by,
      location: r.location,
      sortStatus: r.sort_status,
      arrangeDate: r.arrange_date,
      cashCardReceived: r.cash_card_received,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const EDITABLE_FIELDS: Record<string, string> = {
  obuLabel: 'obu_label',
  installDate: 'install_date',
  installedBy: 'installed_by',
  location: 'location',
  sortStatus: 'sort_status',
  arrangeDate: 'arrange_date',
  cashCardReceived: 'cash_card_received',
};

// POST — create a new OBU record (vehicle must exist in `vehicles` master for FK)
export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    // Honors the Settings → Read & Write Access "Create" toggle (default allow).
    if (!(await canCreateInModule(rolesOf(user), 'obu'))) {
      return NextResponse.json({ success: false, error: 'No permission to create OBU entries' }, { status: 403 });
    }

    const body = await request.json();
    const vehicleNumber = String(body.vehicleNumber ?? '').trim();
    if (!vehicleNumber) return NextResponse.json({ success: false, error: 'Vehicle is required' }, { status: 400 });

    const pool = await getPool();
    const veh = await pool.request()
      .input('vn', sql.NVarChar(50), vehicleNumber)
      .query(`SELECT TOP 1 id FROM vehicles WHERE UPPER(vehicle_number) = UPPER(@vn)`);
    const vehicleId = veh.recordset[0]?.id;
    if (!vehicleId) {
      return NextResponse.json({ success: false, error: `Vehicle "${vehicleNumber}" not found in fleet` }, { status: 400 });
    }

    const cols = ['id', 'vehicle_id', 'vehicle_number'];
    const vals = ['@id', '@vehicleId', '@vn'];
    const req = pool.request()
      .input('id', sql.NVarChar, randomUUID())
      .input('vehicleId', sql.NVarChar, vehicleId)
      .input('vn', sql.NVarChar(50), vehicleNumber);

    let i = 0;
    for (const [key, column] of Object.entries(EDITABLE_FIELDS)) {
      if (!(key in body)) continue;
      const p = `p${i++}`;
      cols.push(column);
      vals.push(`@${p}`);
      const v = body[key];
      req.input(p, sql.NVarChar, v == null || String(v).trim() === '' ? null : String(v).trim());
    }

    await req.query(`INSERT INTO fc_obu_records (${cols.join(', ')}) VALUES (${vals.join(', ')})`);
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json();
    const { id, ...rawFields } = body;
    if (!id) return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 });

    // Filter fields by role permissions
    const { allowed: fields, denied } = await filterEditableFields(rolesOf(user), 'obu', rawFields, EDITABLE_FIELDS);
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

    await req.query(`UPDATE fc_obu_records SET ${setClauses.join(', ')} WHERE id = @id`);
    logPatchAudit(user, 'obu', 'fc_obu_records', id, fields, EDITABLE_FIELDS);

    const row = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`
        SELECT t.id, t.vehicle_number, t.obu_label, t.install_date,
               t.installed_by, t.location, t.sort_status, t.arrange_date,
               t.cash_card_received, t.created_at, t.updated_at, v.model
        FROM fc_obu_records t
        LEFT JOIN fc_fleet_listing v ON v.vehicle_no = t.vehicle_number
        WHERE t.id = @id
      `);

    // Cascade: OBU → fleet listing (obu_install_by)
    const updated = row.recordset[0];
    if (updated?.vehicle_number) {
      await pool.request()
        .input('vn', sql.VarChar(50), updated.vehicle_number)
        .input('val', sql.NVarChar, updated.installed_by || null)
        .query(`UPDATE fc_fleet_listing SET obu_install_by = @val, updated_at = GETDATE() WHERE vehicle_no = @vn`);
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
