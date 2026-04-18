import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { syncDetailingToWorkshop } from '@/server/sync/detailingToWorkshop';

/**
 * POST — Backfill workshop jobs for all detailing jobs that have a non-empty
 * `send_to_workshop` value. Safe to re-run; uses detailing id as the link key
 * so existing workshop jobs are updated or skipped as appropriate.
 */
export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const pool = await getPool();
    const result = await pool.request().query(
      `SELECT id FROM fc_detailing_jobs
       WHERE send_to_workshop IS NOT NULL AND LTRIM(RTRIM(send_to_workshop)) <> ''`,
    );

    const ids: string[] = result.recordset.map((r: { id: string }) => r.id);

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: { id: string; reason: string }[] = [];

    for (const id of ids) {
      try {
        const out = await syncDetailingToWorkshop(id);
        if (out.action === 'create') created++;
        else if (out.action === 'update') updated++;
        else skipped++;
      } catch (err) {
        errors.push({ id, reason: err instanceof Error ? err.message : 'unknown error' });
      }
    }

    return NextResponse.json({
      success: true,
      data: { scanned: ids.length, created, updated, skipped, errors },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workshop sync-from-detailing]', error);
    return NextResponse.json({ success: false, error: 'Backfill failed' }, { status: 500 });
  }
}
