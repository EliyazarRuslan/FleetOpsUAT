import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool } from '@/lib/db';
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

    // Chunked parallelism — each syncDetailingToWorkshop hits the DB, so bound
    // concurrency to avoid exhausting the pool. 10 in flight is safe for typical
    // pool sizes; the operation is admin-only and runs rarely.
    const CONCURRENCY = 10;
    for (let i = 0; i < ids.length; i += CONCURRENCY) {
      const chunk = ids.slice(i, i + CONCURRENCY);
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- intentional chunked parallelism: each chunk runs in parallel via allSettled but chunks are serialized to bound DB pool concurrency
      const settled = await Promise.allSettled(chunk.map((id) => syncDetailingToWorkshop(id)));
      for (let j = 0; j < settled.length; j++) {
        const r = settled[j];
        if (r.status === 'fulfilled') {
          if (r.value.action === 'create') created++;
          else if (r.value.action === 'update') updated++;
          else skipped++;
        } else {
          errors.push({
            id: chunk[j],
            reason: r.reason instanceof Error ? r.reason.message : 'unknown error',
          });
        }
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
