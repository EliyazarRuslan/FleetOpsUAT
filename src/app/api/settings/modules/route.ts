import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { z } from 'zod';
import { NAV_ITEMS } from '@/components/layout/nav-config';
import { logActionAudit } from '@/server/audit';

// Derived from the sidebar nav so the matrix always matches real modules.
const MODULES = NAV_ITEMS.map((item) => item.href);

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const pool = await getReadPool();
    const result = await pool.request().query('SELECT role, nav_href, has_access FROM nav_access ORDER BY role, nav_href');

    // Build matrix: role → { module: boolean }
    const matrix: Record<string, Record<string, boolean>> = {};
    for (const row of result.recordset) {
      if (!matrix[row.role]) matrix[row.role] = {};
      matrix[row.role][row.nav_href] = !!row.has_access;
    }

    return NextResponse.json({ success: true, data: { modules: MODULES, access: matrix } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to load modules' }, { status: 500 });
  }
}

const assignSchema = z.object({
  role: z.string().min(1).max(50),
  module: z.string().min(1).max(50),
  hasAccess: z.boolean(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(request, ['super_admin']);

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = assignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { role, module: navHref, hasAccess } = parsed.data;

    const pool = await getPool();

    // Upsert: check if exists
    const existing = await pool.request()
      .input('role', sql.NVarChar(50), role)
      .input('nav_href', sql.NVarChar(100), navHref)
      .query('SELECT id FROM nav_access WHERE role = @role AND nav_href = @nav_href');

    if (existing.recordset.length > 0) {
      await pool.request()
        .input('id', sql.Int, existing.recordset[0].id)
        .input('has_access', sql.Bit, hasAccess ? 1 : 0)
        .query('UPDATE nav_access SET has_access = @has_access, updated_at = GETDATE() WHERE id = @id');
    } else {
      await pool.request()
        .input('role', sql.NVarChar(50), role)
        .input('nav_href', sql.NVarChar(100), navHref)
        .input('has_access', sql.Bit, hasAccess ? 1 : 0)
        .query('INSERT INTO nav_access (nav_href, role, has_access, updated_at) VALUES (@nav_href, @role, @has_access, GETDATE())');
    }

    logActionAudit(user, {
      action: 'CREATE', module: 'settings', recordTable: 'nav_access', recordId: `${role}::${navHref}`,
      newValue: String(hasAccess),
      summary: `${hasAccess ? 'Granted' : 'Revoked'} ${role} access to module ${navHref}`,
    }).catch((e) => console.error('[settings/modules POST] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to update module access' }, { status: 500 });
  }
}
