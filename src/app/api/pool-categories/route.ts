import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getReadPool, getPool, sql } from '@/lib/db';

/**
 * Managed categories (fc_pool_categories) — scope-aware.
 *
 *   scope 'pool'   → Replacement Pool bands (fc_replacement_pool.allocation)
 *   scope AVAILABLE / LOUST / CLOSE_RENTAL
 *                  → availability tab bands (fc_vehicle_availability.category
 *                    within that source_tab)
 *
 * A managed list lets users create an empty band before assigning vehicles
 * and delete bands they no longer use. GET merges the managed list with any
 * value actually present on a row (so nothing in use disappears) + counts.
 */

const ROLES = ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'] as const;
const SCOPES = ['pool', 'AVAILABLE', 'LOUST', 'CLOSE_RENTAL'] as const;
type Scope = (typeof SCOPES)[number];

function parseScope(raw: string | null): Scope {
  return (SCOPES as readonly string[]).includes(raw ?? '') ? (raw as Scope) : 'pool';
}

/** Live per-name counts for a scope. */
async function countsForScope(pool: Awaited<ReturnType<typeof getReadPool>>, scope: Scope): Promise<Map<string, { original: string; cnt: number }>> {
  const map = new Map<string, { original: string; cnt: number }>();
  if (scope === 'pool') {
    const r = await pool.request().query(`
      SELECT category AS name, COUNT(*) AS cnt FROM fc_replacement_pool
      WHERE category IS NOT NULL AND category <> '' GROUP BY category
    `);
    for (const row of r.recordset as Array<{ name: string; cnt: number }>) map.set(row.name.toLowerCase(), { original: row.name, cnt: row.cnt });
  } else {
    const r = await pool.request()
      .input('tab', sql.NVarChar(20), scope)
      .query(`
        SELECT category AS name, COUNT(*) AS cnt FROM fc_vehicle_availability
        WHERE source_tab = @tab AND category IS NOT NULL AND category <> '' GROUP BY category
      `);
    for (const row of r.recordset as Array<{ name: string; cnt: number }>) map.set(row.name.toLowerCase(), { original: row.name, cnt: row.cnt });
  }
  return map;
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const scope = parseScope(new URL(request.url).searchParams.get('scope'));

    const pool = await getReadPool();
    const [managed, counts] = await Promise.all([
      pool.request().input('scope', sql.NVarChar(20), scope)
        .query('SELECT name, sort_order FROM fc_pool_categories WHERE scope = @scope ORDER BY sort_order, name'),
      countsForScope(pool, scope),
    ]);

    const seen = new Set<string>();
    const categories: Array<{ name: string; count: number; managed: boolean }> = [];
    for (const r of managed.recordset as Array<{ name: string; sort_order: number }>) {
      seen.add(r.name.toLowerCase());
      categories.push({ name: r.name, count: counts.get(r.name.toLowerCase())?.cnt ?? 0, managed: true });
    }
    for (const [key, { original, cnt }] of counts) {
      if (!seen.has(key)) categories.push({ name: original, count: cnt, managed: false });
    }

    return NextResponse.json({ success: true, data: categories });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(60),
  scope: z.enum(SCOPES).default('pool'),
});

export async function POST(request: NextRequest) {
  try {
    await requireModuleAction(request, 'vehicle-availability', 'pool-categories', { legacyRoles: [...ROLES] });
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const { name, scope } = parsed.data;

    const pool = await getPool();
    const dupe = await pool.request()
      .input('scope', sql.NVarChar(20), scope)
      .input('name', sql.NVarChar(60), name)
      .query('SELECT TOP 1 name FROM fc_pool_categories WHERE scope = @scope AND LOWER(name) = LOWER(@name)');
    if (dupe.recordset.length > 0) {
      return NextResponse.json({ success: false, error: `Category "${name}" already exists` }, { status: 409 });
    }

    await pool.request()
      .input('scope', sql.NVarChar(20), scope)
      .input('name', sql.NVarChar(60), name)
      .query(`
        INSERT INTO fc_pool_categories (scope, name, sort_order)
        VALUES (@scope, @name, (SELECT ISNULL(MAX(sort_order), 0) + 1 FROM fc_pool_categories WHERE scope = @scope));
      `);

    return NextResponse.json({ success: true, data: { name } }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[pool-categories POST]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/**
 * DELETE ?name=...&scope=... — remove a managed category; vehicles still on it
 * are reassigned to Unallocated (pool: allocation NULL / availability:
 * category NULL within the tab) so nothing is orphaned.
 */
export async function DELETE(request: NextRequest) {
  try {
    await requireModuleAction(request, 'vehicle-availability', 'pool-categories', { legacyRoles: [...ROLES] });
    const url = new URL(request.url);
    const name = url.searchParams.get('name')?.trim();
    const scope = parseScope(url.searchParams.get('scope'));
    if (!name) return NextResponse.json({ success: false, error: 'Category name required' }, { status: 400 });

    const pool = await getPool();
    let moved = 0;
    if (scope === 'pool') {
      const r = await pool.request().input('name', sql.NVarChar(60), name)
        .query('UPDATE fc_replacement_pool SET category = NULL, updated_at = GETDATE() WHERE category = @name; SELECT @@ROWCOUNT AS moved;');
      moved = (r.recordset as Array<{ moved: number }>)[0]?.moved ?? 0;
    } else {
      const r = await pool.request().input('tab', sql.NVarChar(20), scope).input('name', sql.NVarChar(60), name)
        .query('UPDATE fc_vehicle_availability SET category = NULL, updated_at = SYSUTCDATETIME() WHERE source_tab = @tab AND category = @name; SELECT @@ROWCOUNT AS moved;');
      moved = (r.recordset as Array<{ moved: number }>)[0]?.moved ?? 0;
    }

    await pool.request()
      .input('scope', sql.NVarChar(20), scope)
      .input('name', sql.NVarChar(60), name)
      .query('DELETE FROM fc_pool_categories WHERE scope = @scope AND LOWER(name) = LOWER(@name)');

    return NextResponse.json({ success: true, data: { moved } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[pool-categories DELETE]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
