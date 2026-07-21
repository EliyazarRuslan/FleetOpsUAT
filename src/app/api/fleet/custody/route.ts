import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { listCustody } from '@/server/replacements/custody';

/**
 * Vehicle custody lookup (web).
 *
 * Answers summons tracing for CCEs: given a vehicle and (optionally) an
 * instant in time, returns who physically had custody of it. Read-only —
 * custody legs are opened/closed from the mobile app. See
 * `src/server/replacements/custody.ts` for the system of record.
 */

const querySchema = z.object({
  vehicle: z.string().trim().min(1, 'Vehicle number is required').max(20),
  // datetime-local sends no timezone; accept a plain ISO-ish string and let
  // listCustody() (new Date(...)) interpret it. Must still parse to a date.
  at: z
    .string()
    .trim()
    .min(1)
    .refine((v) => !Number.isNaN(new Date(v).getTime()), 'Invalid datetime')
    .optional(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      vehicle: url.searchParams.get('vehicle') ?? '',
      at: url.searchParams.get('at') ?? undefined,
    });
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 400 },
      );
    }

    const pool = await getReadPool();
    const legs = await listCustody(pool, { vehicleNo: parsed.data.vehicle, at: parsed.data.at });

    // Enrich raw job ids with human-readable job context (Detail ID / contract
    // vehicle / date) — the internal cuid means nothing to a CCE.
    const jobIds = [...new Set(legs.flatMap((l) => (l.jobId ? [l.jobId] : [])))];
    const jobInfo = new Map<string, { detailId: string | null; vehicleNumber: string | null; jobDate: string | null }>();
    if (jobIds.length > 0) {
      const req = pool.request();
      const params = jobIds.map((id, i) => {
        req.input(`j${i}`, sql.VarChar(100), id);
        return `@j${i}`;
      });
      const jobs = await req.query(`
        SELECT id, detail_id, vehicle_number, CONVERT(varchar(10), job_date, 23) AS job_date
        FROM fc_detailing_jobs WHERE id IN (${params.join(', ')})
      `);
      for (const r of jobs.recordset) {
        jobInfo.set(String(r.id), {
          detailId: r.detail_id ?? null,
          vehicleNumber: r.vehicle_number ?? null,
          jobDate: r.job_date ?? null,
        });
      }
    }
    const data = legs.map((l) => ({ ...l, job: l.jobId ? jobInfo.get(l.jobId) ?? null : null }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    console.error('[fleet-custody]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
