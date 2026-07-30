import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { filterEditableFields } from '@/server/fieldPermissions';
import { rolesOf } from '@/types/auth';
import { getReadPool, getPool, sql } from '@/lib/db';

/** Pre-v2 allowlist (was login-only): the export TYPE_ROLES for this module. */
const WRITE_ROLES = [
  'super_admin', 'branch_manager', 'rental_officer', 'inspector', 'workshop_staff',
] as const;

interface LtaRow {
  id: string;
  vehicle_id: string;
  vehicle_number: string;
  status: string | null;
  inspection_open_date: Date | null;
  days_left: number | null;
  svc_days_left: number | null;
  inspection_due_date: Date | null;
  road_tax_expiry: string | null;
  remarks: string | null;
  created_at: Date;
  updated_at: Date;
}

/** Days from now until the due date, floored. Null when no due date. */
function computeDaysLeft(dueDate: Date | null): number | null {
  if (!dueDate) return null;
  const diffMs = dueDate.getTime() - Date.now();
  return Math.floor(diffMs / 86_400_000);
}

function mapRow(r: LtaRow) {
  return {
    id: r.id,
    vehicleId: r.vehicle_id,
    vehicleNumber: r.vehicle_number,
    status: r.status,
    inspectionOpenDate: r.inspection_open_date ? r.inspection_open_date.toISOString() : null,
    daysLeft: computeDaysLeft(r.inspection_due_date),
    svcDaysLeft: r.svc_days_left,
    inspectionDueDate: r.inspection_due_date ? r.inspection_due_date.toISOString() : null,
    roadTaxExpiry: r.road_tax_expiry,
    remarks: r.remarks,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const status = url.searchParams.get('status')?.trim();
    const dueWithinDaysRaw = url.searchParams.get('dueWithinDays');

    const where: string[] = [];
    const pool = await getReadPool();
    const req = pool.request();

    if (status) {
      where.push('status = @status');
      req.input('status', sql.NVarChar(50), status);
    }

    if (dueWithinDaysRaw !== null) {
      const dueWithinDays = parseInt(dueWithinDaysRaw, 10);
      if (Number.isFinite(dueWithinDays)) {
        where.push('inspection_due_date IS NOT NULL AND inspection_due_date <= @dueCutoff');
        req.input('dueCutoff', sql.DateTime2, new Date(Date.now() + dueWithinDays * 86_400_000));
      }
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const result = await req.query(`
      SELECT TOP (500)
        id, vehicle_id, vehicle_number, status, inspection_open_date, days_left,
        svc_days_left, inspection_due_date, road_tax_expiry, remarks,
        created_at, updated_at
      FROM fc_lta_inspections
      ${whereSql}
      ORDER BY inspection_due_date ASC
    `);

    const data = (result.recordset as LtaRow[]).map(mapRow);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[lta-inspections GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load LTA inspections' }, { status: 500 });
  }
}

/** Body key → column, and the field-permission keys checked per edit. */
const EDITABLE_FIELDS: Record<string, string> = {
  status: 'status',
  remarks: 'remarks',
  inspectionOpenDate: 'inspection_open_date',
  inspectionDueDate: 'inspection_due_date',
  roadTaxExpiry: 'road_tax_expiry',
  svcDaysLeft: 'svc_days_left',
};

const patchSchema = z.object({
  status: z.string().max(50).nullable().optional(),
  remarks: z.string().max(1000).nullable().optional(),
  inspectionOpenDate: z.iso.datetime().nullable().optional(),
  inspectionDueDate: z.iso.datetime().nullable().optional(),
  roadTaxExpiry: z.string().max(100).nullable().optional(),
  svcDaysLeft: z.number().int().nullable().optional(),
});

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireModuleView(request, 'lta-inspections', { legacyRoles: [...WRITE_ROLES] });

    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (!id) return NextResponse.json({ success: false, error: 'Missing inspection id' }, { status: 400 });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    // filterEditableFields is value-agnostic (it only keys off the field name),
    // so the nullable/number-valued patch body rides through the string map.
    const { allowed, denied } = await filterEditableFields(
      rolesOf(user), 'lta-inspections',
      parsed.data as unknown as Record<string, string>,
      EDITABLE_FIELDS,
    );
    if (denied.length > 0 && Object.keys(allowed).length === 0) {
      return NextResponse.json({ success: false, error: `No permission to edit: ${denied.join(', ')}` }, { status: 403 });
    }
    const data = allowed as unknown as z.infer<typeof patchSchema>;

    const pool = await getPool();
    const existing = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT 1 FROM fc_lta_inspections WHERE id = @id');
    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    const setClauses: string[] = [];
    const req = pool.request();
    req.input('id', sql.NVarChar(100), id);

    if (data.status !== undefined) {
      setClauses.push('status = @status');
      req.input('status', sql.NVarChar(50), data.status);
    }
    if (data.remarks !== undefined) {
      setClauses.push('remarks = @remarks');
      req.input('remarks', sql.NVarChar(1000), data.remarks);
    }
    if (data.inspectionOpenDate !== undefined) {
      setClauses.push('inspection_open_date = @openDate');
      req.input('openDate', sql.DateTime2, data.inspectionOpenDate ? new Date(data.inspectionOpenDate) : null);
    }
    if (data.inspectionDueDate !== undefined) {
      setClauses.push('inspection_due_date = @dueDate');
      req.input('dueDate', sql.DateTime2, data.inspectionDueDate ? new Date(data.inspectionDueDate) : null);
    }
    if (data.roadTaxExpiry !== undefined) {
      setClauses.push('road_tax_expiry = @roadTax');
      req.input('roadTax', sql.NVarChar(100), data.roadTaxExpiry);
    }
    if (data.svcDaysLeft !== undefined) {
      setClauses.push('svc_days_left = @svcDaysLeft');
      req.input('svcDaysLeft', sql.Int, data.svcDaysLeft);
    }

    if (setClauses.length === 0) {
      return NextResponse.json({ success: false, error: 'No editable fields supplied' }, { status: 400 });
    }
    setClauses.push('updated_at = GETDATE()');

    await req.query(`UPDATE fc_lta_inspections SET ${setClauses.join(', ')} WHERE id = @id`);

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[lta-inspections PATCH]', error);
    return NextResponse.json({ success: false, error: 'Failed to update LTA inspection' }, { status: 500 });
  }
}
