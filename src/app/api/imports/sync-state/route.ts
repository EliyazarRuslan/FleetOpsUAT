/**
 * GET /api/imports/sync-state
 *
 * Returns every row in fc_sync_state so the Settings → Data Sync Status
 * panel can render last-run health per source. Restricted to super_admin
 * because the messages can include connection details / row counts that
 * shouldn't leak to regular users.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getPool } from '@/lib/db';

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json(
      { success: false, error: 'Not authenticated' },
      { status: 401 },
    );
  }
  if (user.role !== 'super_admin') {
    return NextResponse.json(
      { success: false, error: 'Forbidden' },
      { status: 403 },
    );
  }

  try {
    const pool = await getPool();
    const result = await pool.request().query(`
      SELECT source, last_count, last_marker, last_synced_at,
             last_status, last_message, created_at, updated_at
      FROM fc_sync_state
      ORDER BY updated_at DESC
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      source: r.source as string,
      lastCount: r.last_count as number | null,
      lastMarker: r.last_marker as string | null,
      lastSyncedAt: r.last_synced_at instanceof Date ? r.last_synced_at.toISOString() : (r.last_synced_at as string | null),
      lastStatus: r.last_status as string | null,
      lastMessage: r.last_message as string | null,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : (r.created_at as string | null),
      updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : (r.updated_at as string | null),
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    console.error('[sync-state] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to load sync state',
      },
      { status: 500 },
    );
  }
}
