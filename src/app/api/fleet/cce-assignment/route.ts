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
    if (!(await canViewModule(rolesOf(user), 'cce-assignment'))) {
      return NextResponse.json({ success: false, error: 'No permission to view this module' }, { status: 403 });
    }

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT id, sales, cce_customer, backup_cce, towing_vendor,
             tow_phone, transport_code, conditions, customer_name
      FROM fc_cce_assignments
      ORDER BY id
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      sales: r.sales,
      cceCustomer: r.cce_customer,
      backupCce: r.backup_cce,
      towingVendor: r.towing_vendor,
      towPhone: r.tow_phone,
      transportCode: r.transport_code,
      conditions: r.conditions,
      customerName: r.customer_name,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

const EDITABLE_FIELDS: Record<string, string> = {
  cceCustomer: 'cce_customer',
  backupCce: 'backup_cce',
  towingVendor: 'towing_vendor',
  towPhone: 'tow_phone',
  transportCode: 'transport_code',
  conditions: 'conditions',
  customerName: 'customer_name',
};

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json();
    const { id, ...rawFields } = body;
    if (!id) return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 });

    // Filter fields by role permissions
    const { allowed: fields, denied } = await filterEditableFields(rolesOf(user), 'cce-assignment', rawFields, EDITABLE_FIELDS);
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
    await req.query(`UPDATE fc_cce_assignments SET ${setClauses.join(', ')} WHERE id = @id`);
    logPatchAudit(user, 'cce-assignment', 'fc_cce_assignments', id, fields, EDITABLE_FIELDS);

    const row = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`
        SELECT id, sales, cce_customer, backup_cce, towing_vendor,
               tow_phone, transport_code, conditions, customer_name
        FROM fc_cce_assignments WHERE id = @id
      `);

    // Cascade to fleet listing: sync CCE fields for matching sales/customer
    const updated = row.recordset[0];
    if (updated?.sales) {
      await pool.request()
        .input('sales', sql.NVarChar, updated.sales)
        .input('cce', sql.NVarChar, updated.cce_customer || null)
        .input('backup', sql.NVarChar, updated.backup_cce || null)
        .input('towing', sql.NVarChar, updated.towing_vendor || null)
        .input('phone', sql.NVarChar, updated.tow_phone || null)
        .query(`
          UPDATE fc_fleet_listing
          SET cce_customer = @cce, backup_cce = @backup, towing_vendor = @towing, tow_phone = @phone, updated_at = GETDATE()
          WHERE salesman = @sales
        `);

      // Parallel cascade to the `vehicles` master so Command Center / Workshop /
      // mobile see the same CCE owner / backup. Match the fleet-listing rows for
      // this salesman by vehicle_no → vehicles.vehicle_number. No-op if none match.
      await pool.request()
        .input('sales', sql.NVarChar, updated.sales)
        .input('cce', sql.NVarChar, updated.cce_customer || null)
        .input('backup', sql.NVarChar, updated.backup_cce || null)
        .query(`
          UPDATE vehicles
          SET cce_owner = @cce, backup_owner = @backup, updated_at = GETDATE()
          WHERE vehicle_number IN (
            SELECT vehicle_no FROM fc_fleet_listing WHERE salesman = @sales
          )
        `);
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
