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
    if (!(await canViewModule(rolesOf(user), 'my-vep'))) {
      return NextResponse.json({ success: false, error: 'No access to MY VEP' }, { status: 403 });
    }

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT id, vehicle_number, vehicle_type, owner_category, status,
             vep_status, payment_date, expiry_date
      FROM fc_malaysia_vep
      ORDER BY id
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicleNo: r.vehicle_number,
      type: r.vehicle_type,
      ownerCategory: r.owner_category,
      status: r.status,
      vepStatus: r.vep_status,
      paymentDate: r.payment_date,
      expiryDate: r.expiry_date,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const EDITABLE_FIELDS: Record<string, string> = {
  type: 'vehicle_type',
  ownerCategory: 'owner_category',
  status: 'status',
  vepStatus: 'vep_status',
  paymentDate: 'payment_date',
  expiryDate: 'expiry_date',
};

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json();
    const { id, ...rawFields } = body;
    if (!id) return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 });

    // Filter fields by role permissions
    const { allowed: fields, denied } = await filterEditableFields(rolesOf(user), 'my-vep', rawFields, EDITABLE_FIELDS);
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

    await req.query(`UPDATE fc_malaysia_vep SET ${setClauses.join(', ')} WHERE id = @id`);
    logPatchAudit(user, 'my-vep', 'fc_malaysia_vep', id, fields, EDITABLE_FIELDS);

    const row = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`SELECT id, vehicle_number, vehicle_type, owner_category, status, vep_status, payment_date, expiry_date, created_at, updated_at FROM fc_malaysia_vep WHERE id = @id`);

    return NextResponse.json({ success: true, data: row.recordset[0] });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
