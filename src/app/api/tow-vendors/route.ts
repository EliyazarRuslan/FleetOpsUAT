import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleCreate } from '@/server/accessControl';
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

function newId(): string {
  return `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(255),
  phone: z.string().trim().max(50).optional(),
  email: z.string().trim().email().max(255).optional(),
  coverageArea: z.string().trim().max(500).optional(),
  rateNotes: z.string().trim().max(1000).optional(),
  active: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'recoveries', { legacyRoles: VENDOR_READ_ROLES });

    const { searchParams } = new URL(request.url);
    const activeParam = searchParams.get('active');
    const q = searchParams.get('q')?.trim() ?? '';

    // Default true; pass `active=false` for inactive or `active=all` to skip filter.
    const filterActive = activeParam === 'all' ? null : activeParam === 'false' ? false : true;

    const pool = await getReadPool();
    const req = pool.request();
    const whereParts: string[] = [];
    if (filterActive !== null) {
      req.input('active', sql.Bit, filterActive);
      whereParts.push('active = @active');
    }
    if (q) {
      req.input('q', sql.NVarChar(255), q);
      whereParts.push("name LIKE @q + '%'");
    }
    const where = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';

    const result = await req.query(`
      SELECT id, name, phone, email, coverage_area, rate_notes, active, created_at, updated_at
      FROM fc_tow_vendors
      ${where}
      ORDER BY name ASC
    `);

    return NextResponse.json({ success: true, data: result.recordset });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[tow-vendors]', error);
    return NextResponse.json({ success: false, error: 'Failed to load tow vendors' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireModuleCreate(request, 'recoveries', { legacyRoles: VENDOR_WRITE_ROLES });

    const body = await request.json().catch(() => null);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const id = newId();
    const pool = await getPool();

    try {
      await pool
        .request()
        .input('id', sql.NVarChar(100), id)
        .input('name', sql.NVarChar(255), parsed.data.name)
        .input('phone', sql.NVarChar(50), parsed.data.phone ?? null)
        .input('email', sql.NVarChar(255), parsed.data.email ?? null)
        .input('coverage_area', sql.NVarChar(500), parsed.data.coverageArea ?? null)
        .input('rate_notes', sql.NVarChar(1000), parsed.data.rateNotes ?? null)
        .input('active', sql.Bit, parsed.data.active ?? true)
        .query(`
          INSERT INTO fc_tow_vendors (id, name, phone, email, coverage_area, rate_notes, active)
          VALUES (@id, @name, @phone, @email, @coverage_area, @rate_notes, @active)
        `);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      // SQL Server unique constraint violation (error 2627 or 2601)
      if (/2627|2601|UNIQUE KEY|duplicate key/i.test(msg)) {
        return NextResponse.json(
          { success: false, error: 'Vendor name already exists' },
          { status: 409 },
        );
      }
      throw err;
    }

    return NextResponse.json(
      { success: true, data: { id, name: parsed.data.name } },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[tow-vendors]', error);
    return NextResponse.json({ success: false, error: 'Failed to create tow vendor' }, { status: 500 });
  }
}
