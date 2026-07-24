import { rolesOf } from '@/types/auth';
import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';
import { filterEditableFields, canViewModule } from '@/server/fieldPermissions';

/**
 * Combined Malaysia VEP view. Singapore-registered vehicles only need a
 * Malaysia VEP, so the two legacy sources are merged into one listing:
 *   fc_vep_records   — JPJ tag status / install tracking (per vehicle)
 *   fc_malaysia_vep  — VEP registration: tag status, payment, expiry
 * Joined on vehicle_number. Row id = vehicle_number.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'vep'))) {
      return NextResponse.json({ success: false, error: 'No permission to view this module' }, { status: 403 });
    }

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT
        COALESCE(s.vehicle_number, m.vehicle_number) AS vehicle_number,
        s.jpj_status, s.need_install, s.arrange_date, s.remarks,
        m.vehicle_type, m.status AS tag_status, m.vep_status, m.payment_date, m.expiry_date
      FROM fc_vep_records s
      FULL OUTER JOIN fc_malaysia_vep m ON m.vehicle_number = s.vehicle_number
      ORDER BY COALESCE(s.vehicle_number, m.vehicle_number)
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.vehicle_number,
      vehicleNumber: r.vehicle_number,
      vepStatus: r.vep_status,
      tagStatus: r.tag_status,
      jpjStatus: r.jpj_status,
      needInstall: r.need_install,
      vehicleType: r.vehicle_type,
      paymentDate: r.payment_date,
      expiryDate: r.expiry_date,
      arrangeDate: r.arrange_date,
      remarks: r.remarks,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

// Field → physical column, split by backing table.
const SG_FIELDS: Record<string, string> = {
  jpjStatus: 'jpj_status',
  needInstall: 'need_install',
  arrangeDate: 'arrange_date',
  remarks: 'remarks',
};
const MY_FIELDS: Record<string, string> = {
  vepStatus: 'vep_status',
  tagStatus: 'status',
  vehicleType: 'vehicle_type',
  paymentDate: 'payment_date',
  expiryDate: 'expiry_date',
};
const EDITABLE_FIELDS: Record<string, string> = { ...SG_FIELDS, ...MY_FIELDS };

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json();
    const { id, ...rawFields } = body; // id === vehicle_number
    if (!id) return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 });

    const { allowed: fields, denied } = await filterEditableFields(rolesOf(user), 'vep', rawFields, EDITABLE_FIELDS);
    if (denied.length > 0 && Object.keys(fields).length === 0) {
      return NextResponse.json({ success: false, error: `No permission to edit: ${denied.join(', ')}` }, { status: 403 });
    }

    const sgFields = Object.fromEntries(Object.entries(fields).filter(([k]) => k in SG_FIELDS));
    const myFields = Object.fromEntries(Object.entries(fields).filter(([k]) => k in MY_FIELDS));
    if (Object.keys(sgFields).length === 0 && Object.keys(myFields).length === 0) {
      return NextResponse.json({ success: false, error: 'No valid fields to update' }, { status: 400 });
    }

    const pool = await getPool();

    // fc_vep_records (has updated_at; FK vehicle_id → vehicles.id required on insert)
    if (Object.keys(sgFields).length > 0) {
      const set: string[] = [];
      const req = pool.request().input('vn', sql.NVarChar, id);
      let i = 0;
      for (const [key, value] of Object.entries(sgFields)) {
        const p = `p${i++}`;
        set.push(`${SG_FIELDS[key]} = @${p}`);
        req.input(p, sql.NVarChar, value == null ? null : String(value));
      }
      const upd = await req.query(`UPDATE fc_vep_records SET ${set.join(', ')}, updated_at = GETDATE() WHERE vehicle_number = @vn`);
      if (upd.rowsAffected[0] === 0) {
        const veh = await pool.request().input('vn', sql.NVarChar, id)
          .query('SELECT TOP 1 id FROM vehicles WHERE vehicle_number = @vn');
        const vehicleId = veh.recordset[0]?.id;
        if (vehicleId) {
          const ins = pool.request()
            .input('id', sql.NVarChar, randomUUID())
            .input('vehicleId', sql.NVarChar, vehicleId)
            .input('vn', sql.NVarChar, id);
          const cols = ['id', 'vehicle_id', 'vehicle_number'];
          const vals = ['@id', '@vehicleId', '@vn'];
          let j = 0;
          for (const [key, value] of Object.entries(sgFields)) {
            const p = `q${j++}`;
            cols.push(SG_FIELDS[key]);
            vals.push(`@${p}`);
            ins.input(p, sql.NVarChar, value == null ? null : String(value));
          }
          await ins.query(`INSERT INTO fc_vep_records (${cols.join(', ')}) VALUES (${vals.join(', ')})`);
        }
      }
      logPatchAudit(user, 'vep', 'fc_vep_records', id, sgFields, SG_FIELDS);

      // Cascade VEP status → fleet listing vep_install (mirrors legacy behavior)
      if ('jpjStatus' in sgFields || 'needInstall' in sgFields) {
        await pool.request()
          .input('vn', sql.NVarChar, id)
          .input('val', sql.NVarChar, (sgFields.jpjStatus ?? null) as string | null)
          .query(`UPDATE fc_fleet_listing SET vep_install = @val, updated_at = GETDATE() WHERE vehicle_no = @vn AND @val IS NOT NULL`);
      }
    }

    // fc_malaysia_vep (NO updated_at column; id nvarchar, no FK)
    if (Object.keys(myFields).length > 0) {
      const set: string[] = [];
      const req = pool.request().input('vn', sql.NVarChar, id);
      let i = 0;
      for (const [key, value] of Object.entries(myFields)) {
        const p = `p${i++}`;
        set.push(`${MY_FIELDS[key]} = @${p}`);
        req.input(p, sql.NVarChar, value == null ? null : String(value));
      }
      const upd = await req.query(`UPDATE fc_malaysia_vep SET ${set.join(', ')} WHERE vehicle_number = @vn`);
      if (upd.rowsAffected[0] === 0) {
        const ins = pool.request()
          .input('id', sql.NVarChar, randomUUID())
          .input('vn', sql.NVarChar, id);
        const cols = ['id', 'vehicle_number'];
        const vals = ['@id', '@vn'];
        let j = 0;
        for (const [key, value] of Object.entries(myFields)) {
          const p = `q${j++}`;
          cols.push(MY_FIELDS[key]);
          vals.push(`@${p}`);
          ins.input(p, sql.NVarChar, value == null ? null : String(value));
        }
        await ins.query(`INSERT INTO fc_malaysia_vep (${cols.join(', ')}) VALUES (${vals.join(', ')})`);
      }
      logPatchAudit(user, 'vep', 'fc_malaysia_vep', id, myFields, MY_FIELDS);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
