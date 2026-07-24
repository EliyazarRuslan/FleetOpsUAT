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
    if (!(await canViewModule(rolesOf(user), 'fmp'))) {
      return NextResponse.json({ success: false, error: 'No permission to view this module' }, { status: 403 });
    }

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT t.id, t.vehicle_number, t.workshop_fmp, t.interval_months,
             t.interval_km, t.next_service_date, t.cce, t.cannot_miss,
             t.remarks, v.customer_name AS customer, v.model
      FROM fc_fmp_records t
      LEFT JOIN fc_fleet_listing v ON v.vehicle_no = t.vehicle_number
      ORDER BY t.id
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicleNo: r.vehicle_number,
      customer: r.customer,
      model: r.model,
      workshopFmp: r.workshop_fmp,
      intervalMonths: r.interval_months,
      nextServiceDate: r.next_service_date,
      cce: r.cce,
      cannotMiss: r.cannot_miss,
      remarks: r.remarks,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

const EDITABLE_FIELDS: Record<string, string> = {
  workshopFmp: 'workshop_fmp',
  intervalMonths: 'interval_months',
  intervalKm: 'interval_km',
  nextServiceDate: 'next_service_date',
  cce: 'cce',
  cannotMiss: 'cannot_miss',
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
    const { allowed: fields, denied } = await filterEditableFields(rolesOf(user), 'fmp', rawFields, EDITABLE_FIELDS);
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
    await req.query(`UPDATE fc_fmp_records SET ${setClauses.join(', ')} WHERE id = @id`);
    logPatchAudit(user, 'fmp', 'fc_fmp_records', id, fields, EDITABLE_FIELDS);

    const row = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`
        SELECT t.id, t.vehicle_number, t.workshop_fmp, t.interval_months,
               t.interval_km, t.next_service_date, t.cce, t.cannot_miss,
               t.remarks, v.customer_name AS customer, v.model
        FROM fc_fmp_records t
        LEFT JOIN fc_fleet_listing v ON v.vehicle_no = t.vehicle_number
        WHERE t.id = @id
      `);

    // Cascade: FMP workshop → fleet listing dps_fmp
    const updated = row.recordset[0];
    if (updated?.vehicle_number) {
      await pool.request()
        .input('vn', sql.VarChar(50), updated.vehicle_number)
        .input('val', sql.NVarChar, updated.workshop_fmp || null)
        .query(`UPDATE fc_fleet_listing SET dps_fmp = @val, updated_at = GETDATE() WHERE vehicle_no = @vn`);
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
