import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';

/**
 * GET /api/detailing/journey?id=<jobId>
 * Job Journey timeline: creation, every reschedule hop (carry-forward /
 * manual / promote), attendance, and completion — the expanded card renders
 * it as a vertical timeline.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'detailing');

    const id = (request.nextUrl.searchParams.get('id') ?? '').trim().slice(0, 100);
    if (!id) return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });

    const pool = await getReadPool();
    const [jobResult, movesResult] = await Promise.all([
      pool.request().input('id', sql.VarChar(100), id).query(`
        SELECT CONVERT(varchar(10), job_date, 23) AS job_date, time_slot, status,
               job_creation_date, created_at, attended_by, attended_at, completed_by, updated_at
        FROM fc_detailing_jobs WHERE id = @id
      `),
      pool.request().input('id', sql.NVarChar(100), id).query(`
        SELECT CONVERT(varchar(10), from_date, 23) AS from_date, from_slot,
               CONVERT(varchar(10), to_date, 23) AS to_date, to_slot,
               reason, moved_by, created_at
        FROM fc_detailing_job_moves WHERE job_id = @id ORDER BY created_at
      `),
    ]);

    const job = jobResult.recordset[0];
    if (!job) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });

    type Event = { at: string | null; kind: string; label: string; detail?: string };
    const events: Event[] = [];

    events.push({
      at: job.created_at ? new Date(job.created_at).toISOString() : null,
      kind: 'CREATED',
      label: 'Job created',
      detail: job.job_creation_date ? `Sheet date ${job.job_creation_date}` : undefined,
    });

    for (const m of movesResult.recordset as Array<Record<string, unknown>>) {
      const reason = String(m.reason);
      events.push({
        at: m.created_at ? new Date(m.created_at as string).toISOString() : null,
        kind: reason,
        label:
          reason === 'CARRY_FORWARD'
            ? `Not taken — carried forward to ${m.to_date}`
            : reason === 'PROMOTE'
              ? `Promoted to ${m.to_date} · ${m.to_slot}`
              : reason === 'REPL_REJECTED'
                ? 'Replacement rejected by customer — moved to Wait List'
                : `Rescheduled ${m.from_date} · ${m.from_slot ?? '—'} → ${m.to_date} · ${m.to_slot ?? '—'}`,
        detail: m.moved_by ? `by ${m.moved_by}` : undefined,
      });
    }

    if (job.attended_at) {
      events.push({
        at: new Date(job.attended_at).toISOString(),
        kind: 'ATTENDED',
        label: `Attended${job.attended_by ? ` by ${job.attended_by}` : ''}`,
      });
    }
    if (job.status === 'READY_RETURN') {
      events.push({ at: job.updated_at ? new Date(job.updated_at).toISOString() : null, kind: 'READY_RETURN', label: 'Ready to return' });
    }
    if (job.status === 'COMPLETED') {
      events.push({
        at: job.updated_at ? new Date(job.updated_at).toISOString() : null,
        kind: 'COMPLETED',
        label: `Completed${job.completed_by ? ` by ${job.completed_by}` : ''}`,
      });
    }

    return NextResponse.json({
      success: true,
      data: { current: { date: job.job_date, slot: job.time_slot, status: job.status }, events },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[detailing journey] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load journey' }, { status: 500 });
  }
}
