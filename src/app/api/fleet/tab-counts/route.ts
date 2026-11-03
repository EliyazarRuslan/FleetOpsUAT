import { rolesOf } from '@/types/auth';
import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { canViewModule } from '@/server/fieldPermissions';
import { REGISTER_COUNT_SOURCES, type RegisterCountSource } from './registerCounts';

type ReadPool = Awaited<ReturnType<typeof getReadPool>>;

/** One register's count, or null when the user can't view it or the read failed. */
async function countRegister(pool: ReadPool, roles: string[], tabId: string, source: RegisterCountSource): Promise<number | null> {
  if (!(await canViewModule(roles, source.module))) return null;
  try {
    const result = await pool.request().query(source.sql);
    const n = Number(result.recordset[0]?.n);
    return Number.isFinite(n) ? n : null;
  } catch (err) {
    // One missing/broken table must not hide the others — the tab stays visible.
    console.error(`[fleet/tab-counts] count failed for ${tabId}:`, err);
    return null;
  }
}

/**
 * GET /api/fleet/tab-counts — row count per Fleet register tab, read-only.
 * Registers the user can't view (or whose count failed) are left out, so the
 * page keeps showing those tabs exactly as before.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const roles = rolesOf(user);
    const pool = await getReadPool();
    const entries = Object.entries(REGISTER_COUNT_SOURCES);
    const counts = await Promise.all(entries.map(([tabId, source]) => countRegister(pool, roles, tabId, source)));
    const data: Record<string, number> = Object.fromEntries(
      entries.flatMap(([tabId], i) => (counts[i] === null ? [] : [[tabId, counts[i]]])),
    );
    return NextResponse.json({ success: true, data });
  } catch (err) {
    console.error('[fleet/tab-counts] failed:', err);
    return NextResponse.json({ success: false, error: 'Could not load register counts' }, { status: 500 });
  }
}
