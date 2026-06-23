import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

/**
 * Vendor master data item (Module H).
 *   PATCH  /api/vendors/[id]  — update fields (super_admin / branch_manager)
 *   DELETE /api/vendors/[id]  — remove vendor
 */
const WRITE_ROLES: Role[] = ['super_admin', 'branch_manager'];

const patchSchema = z.object({
  name: z.string().trim().min(1).max(255).optional(),
  contactPerson: z.string().trim().max(255).nullable().optional(),
  phone: z.string().trim().max(50).nullable().optional(),
  email: z.string().trim().email().max(255).nullable().optional().or(z.literal('')),
  address: z.string().trim().max(500).nullable().optional(),
  services: z.string().trim().max(500).nullable().optional(),
  active: z.boolean().optional(),
});

const COLS: Record<string, { col: string; type: () => unknown }> = {
  name: { col: 'name', type: () => sql.NVarChar(255) },
  contactPerson: { col: 'contact_person', type: () => sql.NVarChar(255) },
  phone: { col: 'phone', type: () => sql.NVarChar(50) },
  email: { col: 'email', type: () => sql.NVarChar(255) },
  address: { col: 'address', type: () => sql.NVarChar(500) },
  services: { col: 'services', type: () => sql.NVarChar(500) },
  active: { col: 'active', type: () => sql.Bit },
};

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, WRITE_ROLES);
    const { id } = await params;

    const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 422 },
      );
    }

    const entries = Object.entries(parsed.data);
    if (entries.length === 0) {
      return NextResponse.json({ success: false, error: 'No fields to update' }, { status: 400 });
    }

    const pool = await getPool();
    const req = pool.request().input('id', sql.NVarChar(100), id);
    const sets: string[] = [];
    for (const [key, value] of entries) {
      const meta = COLS[key];
      if (!meta) continue;
      const normalized = key === 'email' && value === '' ? null : value;
      req.input(key, meta.type() as never, normalized as never);
      sets.push(`${meta.col} = @${key}`);
    }
    sets.push('updated_at = SYSUTCDATETIME()');

    const result = await req.query(`
      UPDATE fc_vendors SET ${sets.join(', ')} WHERE id = @id;
      SELECT @@ROWCOUNT AS affected;
    `);
    if (result.recordset[0]?.affected === 0) {
      return NextResponse.json({ success: false, error: 'Vendor not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vendors PATCH]', error);
    return NextResponse.json({ success: false, error: 'Failed to update vendor' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, WRITE_ROLES);
    const { id } = await params;

    const pool = await getPool();
    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        DELETE FROM fc_vendors WHERE id = @id;
        SELECT @@ROWCOUNT AS affected;
      `);
    if (result.recordset[0]?.affected === 0) {
      return NextResponse.json({ success: false, error: 'Vendor not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vendors DELETE]', error);
    return NextResponse.json({ success: false, error: 'Failed to delete vendor' }, { status: 500 });
  }
}
