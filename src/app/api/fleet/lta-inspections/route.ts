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
    if (!(await canViewModule(rolesOf(user), 'lta'))) {
      return NextResponse.json({ success: false, error: 'No permission to view this module' }, { status: 403 });
    }

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT t.id, t.vehicle_number, t.status, t.inspection_open_date,
             t.days_left, t.svc_days_left, t.inspection_due_date,
             t.road_tax_expiry, t.remarks, t.created_at, t.updated_at,
             v.model
      FROM fc_lta_inspections t
      LEFT JOIN fc_fleet_listing v ON v.vehicle_no = t.vehicle_number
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
  inspectionOpenDate: 'inspection_open_date',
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
    const { allowed: fields, denied } = await filterEditableFields(rolesOf(user), 'lta', rawFields, EDITABLE_FIELDS);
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

    await req.query(`UPDATE fc_lta_inspections SET ${setClauses.join(', ')} WHERE id = @id`);
    logPatchAudit(user, 'lta', 'fc_lta_inspections', id, fields, EDITABLE_FIELDS);

    const row = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`
        SELECT t.id, t.vehicle_number, t.status, t.inspection_open_date,
               t.days_left, t.svc_days_left, t.inspection_due_date,
               t.road_tax_expiry, t.remarks, t.created_at, t.updated_at,
               v.model
        FROM fc_lta_inspections t
        LEFT JOIN fc_fleet_listing v ON v.vehicle_no = t.vehicle_number
        WHERE t.id = @id
      `);

    // Cascade: LTA → fleet listing (only non-null fields to avoid wiping existing data)
    const updated = row.recordset[0];
    if (updated?.vehicle_number) {
      const setClauses: string[] = [];
      const cascadeReq = pool.request().input('vn', sql.VarChar(50), updated.vehicle_number);
      if (updated.inspection_open_date) {
        cascadeReq.input('open', sql.NVarChar, new Date(updated.inspection_open_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' }));
        setClauses.push('lta_open_date = @open');
      }
      if (updated.inspection_due_date) {
        cascadeReq.input('due', sql.NVarChar, new Date(updated.inspection_due_date).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' }));
        setClauses.push('lta_due_date = @due');
      }
      if (updated.days_left != null) {
        cascadeReq.input('days', sql.NVarChar, String(updated.days_left));
        setClauses.push('lta_days_to_due = @days');
      }
      if (setClauses.length > 0) {
        setClauses.push('updated_at = GETDATE()');
        await cascadeReq.query(`UPDATE fc_fleet_listing SET ${setClauses.join(', ')} WHERE vehicle_no = @vn`);
      }
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
