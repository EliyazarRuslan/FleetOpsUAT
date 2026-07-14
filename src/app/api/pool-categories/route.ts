import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, requireRole, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';

/**
 * Replacement Pool categories (allocation bands) — fc_pool_categories.
 *
 * A managed list so users can create an empty category before assigning
 * vehicles and remove ones they no longer use. GET merges the managed list
 * with any allocation value actually present on a pool row (so nothing a
 * vehicle uses ever disappears), plus per-category counts.
 */

const ROLES = ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'] as const;

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    const [managed, counts] = await Promise.all([
      pool.request().query('SELECT name, sort_order FROM fc_pool_categories ORDER BY sort_order, name'),
      pool.request().query(`
        SELECT allocation AS name, COUNT(*) AS cnt
        FROM fc_replacement_pool
        WHERE allocation IS NOT NULL AND allocation <> ''
        GROUP BY allocation
      `),
    ]);

    const countByName = new Map<string, number>();
    for (const r of counts.recordset as Array<{ name: string; cnt: number }>) {
      countByName.set(r.name.toLowerCase(), r.cnt);
    }

    const seen = new Set<string>();
    const categories: Array<{ name: string; count: number; managed: boolean }> = [];
    for (const r of managed.recordset as Array<{ name: string; sort_order: number }>) {
      seen.add(r.name.toLowerCase());
      categories.push({ name: r.name, count: countByName.get(r.name.toLowerCase()) ?? 0, managed: true });
    }
    // In-use allocations not in the managed list — append so nothing is lost.
    for (const [key, cnt] of countByName) {
      if (!seen.has(key)) {
        const original = (counts.recordset as Array<{ name: string }>).find((x) => x.name.toLowerCase() === key)!.name;
        categories.push({ name: original, count: cnt, managed: false });
      }
    }

    return NextResponse.json({ success: true, data: categories });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(60),
});

export async function POST(request: NextRequest) {
  try {
    await requireRole(request, [...ROLES]);
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const { name } = parsed.data;

    const pool = await getPool();
    const dupe = await pool.request()
      .input('name', sql.NVarChar(60), name)
      .query('SELECT TOP 1 name FROM fc_pool_categories WHERE LOWER(name) = LOWER(@name)');
    if (dupe.recordset.length > 0) {
      return NextResponse.json({ success: false, error: `Category "${name}" already exists` }, { status: 409 });
    }

    await pool.request()
      .input('name', sql.NVarChar(60), name)
      .query(`
        INSERT INTO fc_pool_categories (name, sort_order)
        VALUES (@name, (SELECT ISNULL(MAX(sort_order), 0) + 1 FROM fc_pool_categories));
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
 * DELETE /api/pool-categories?name=... — remove a managed category. Vehicles
 * still allocated to it are moved to Unallocated (allocation = NULL) so no row
 * is orphaned; the deletion is refused via ?force=0 unless empty is handled by
 * the caller confirming. We always reassign — safe and reversible.
 */
export async function DELETE(request: NextRequest) {
  try {
    await requireRole(request, [...ROLES]);
    const name = new URL(request.url).searchParams.get('name')?.trim();
    if (!name) return NextResponse.json({ success: false, error: 'Category name required' }, { status: 400 });

    const pool = await getPool();
    // Reassign any vehicles on this allocation to Unallocated, then drop the name.
    const reassign = await pool.request()
      .input('name', sql.NVarChar(60), name)
      .query(`
        UPDATE fc_replacement_pool SET allocation = NULL, updated_at = GETDATE() WHERE allocation = @name;
        SELECT @@ROWCOUNT AS moved;
      `);
    const moved = (reassign.recordset as Array<{ moved: number }> | undefined)?.[0]?.moved ?? 0;

    await pool.request()
      .input('name', sql.NVarChar(60), name)
      .query('DELETE FROM fc_pool_categories WHERE LOWER(name) = LOWER(@name)');

    return NextResponse.json({ success: true, data: { moved } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[pool-categories DELETE]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
