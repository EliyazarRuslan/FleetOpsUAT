import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getPool, getReadPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

const VENDOR_READ_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'recovery_team',
  'cce',
  'customer_service',
  'traffic_controller',
];
const VENDOR_WRITE_ROLES: Role[] = ['super_admin', 'branch_manager'];

const updateSchema = z.object({
  name: z.string().trim().min(1).max(255).optional(),
  phone: z.string().trim().max(50).nullable().optional(),
  email: z.string().trim().email().max(255).nullable().optional(),
  coverageArea: z.string().trim().max(500).nullable().optional(),
  rateNotes: z.string().trim().max(1000).nullable().optional(),
  active: z.boolean().optional(),
});

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireModuleView(request, 'recoveries', { legacyRoles: VENDOR_READ_ROLES });

    const { id } = await params;
    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT id, name, phone, email, coverage_area, rate_notes, active, created_at, updated_at
        FROM fc_tow_vendors
        WHERE id = @id
      `);

    if (result.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Vendor not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: result.recordset[0] });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[tow-vendors]', error);
    return NextResponse.json({ success: false, error: 'Failed to load vendor' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireModuleView(request, 'recoveries', { legacyRoles: VENDOR_WRITE_ROLES });

    const { id } = await params;
    const body = await request.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const pool = await getPool();
    const existing = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT id FROM fc_tow_vendors WHERE id = @id');
    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Vendor not found' }, { status: 404 });
    }

    const sets: string[] = [];
    const req = pool.request().input('id', sql.NVarChar(100), id);

    if (parsed.data.name !== undefined) {
      req.input('name', sql.NVarChar(255), parsed.data.name);
      sets.push('name = @name');
    }
    if (parsed.data.phone !== undefined) {
      req.input('phone', sql.NVarChar(50), parsed.data.phone);
      sets.push('phone = @phone');
    }
    if (parsed.data.email !== undefined) {
      req.input('email', sql.NVarChar(255), parsed.data.email);
      sets.push('email = @email');
    }
    if (parsed.data.coverageArea !== undefined) {
      req.input('coverage_area', sql.NVarChar(500), parsed.data.coverageArea);
      sets.push('coverage_area = @coverage_area');
    }
    if (parsed.data.rateNotes !== undefined) {
      req.input('rate_notes', sql.NVarChar(1000), parsed.data.rateNotes);
      sets.push('rate_notes = @rate_notes');
    }
    if (parsed.data.active !== undefined) {
      req.input('active', sql.Bit, parsed.data.active);
      sets.push('active = @active');
    }

    if (sets.length === 0) {
      return NextResponse.json({ success: false, error: 'No fields to update' }, { status: 400 });
    }
    sets.push('updated_at = GETDATE()');

    try {
      await req.query(`UPDATE fc_tow_vendors SET ${sets.join(', ')} WHERE id = @id`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/2627|2601|UNIQUE KEY|duplicate key/i.test(msg)) {
        return NextResponse.json(
          { success: false, error: 'Vendor name already exists' },
          { status: 409 },
        );
      }
      throw err;
    }

    return NextResponse.json({ success: true, data: { id } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[tow-vendors]', error);
    return NextResponse.json({ success: false, error: 'Failed to update vendor' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireModuleView(request, 'recoveries', { legacyRoles: VENDOR_WRITE_ROLES });

    const { id } = await params;
    const pool = await getPool();

    const existing = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT id FROM fc_tow_vendors WHERE id = @id');
    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Vendor not found' }, { status: 404 });
    }

    const dispatches = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT TOP 1 id FROM fc_tow_dispatches WHERE vendor_id = @id');
    if (dispatches.recordset.length > 0) {
      return NextResponse.json(
        { success: false, error: 'Vendor has dispatches, set inactive instead' },
        { status: 409 },
      );
    }

    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query('DELETE FROM fc_tow_vendors WHERE id = @id');

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[tow-vendors]', error);
    return NextResponse.json({ success: false, error: 'Failed to delete vendor' }, { status: 500 });
  }
}
