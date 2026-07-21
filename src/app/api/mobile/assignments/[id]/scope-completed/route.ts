import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import {
  normalizeWorkshopScopes,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';

/**
 * POST /api/mobile/assignments/[id]/scope-completed
 *
 * The CCR taps "Completed Job" — marks ONLY the workshop pairs assigned to
 * them (`pair.ccr` matches their name) as completed. The job itself stays
 * open (other CCRs may still be working their pairs); whole-job completion
 * remains the separate "Submit Job" flow. On the web planner the completed
 * pair's row highlights light green. Idempotent — re-tapping changes nothing.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;

    const pool = await getPool();
    const jobResult = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query<{ workshop_scopes: string | null }>(
        `SELECT workshop_scopes FROM fc_detailing_jobs WHERE id = @id`,
      );

    const job = jobResult.recordset[0];
    if (!job) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    const pairs = normalizeWorkshopScopes(job.workshop_scopes);
    // Match on email (stable identity); fall back to name only for legacy pairs
    // that carry no ccrEmail.
    const meName = mobileUser.fullName.trim().toLowerCase();
    const meEmail = mobileUser.email.trim().toLowerCase();
    const isMine = (p: WorkshopScopePair): boolean => {
      const pe = (p.ccrEmail ?? '').trim().toLowerCase();
      if (pe) return meEmail !== '' && pe === meEmail;
      return meName !== '' && (p.ccr ?? '').trim().toLowerCase() === meName;
    };
    let matched = 0;
    const next = pairs.map((p) => {
      if (!isMine(p)) return p;
      matched++;
      return { ...p, completed: true };
    });

    if (matched === 0) {
      return NextResponse.json(
        { success: false, error: 'No workshop scope is assigned to you on this job' },
        { status: 400 },
      );
    }

    // Only the pairs JSON changes — the legacy mirror columns derive from
    // workshop/scope text, which is untouched here.
    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('ws', sql.NVarChar, JSON.stringify(next))
      .query(
        `UPDATE fc_detailing_jobs SET workshop_scopes = @ws, updated_at = GETDATE() WHERE id = @id`,
      );

    return NextResponse.json({ success: true, data: { completedPairs: matched } });
  } catch (error) {
    console.error('[mobile scope-completed] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to mark scope completed' },
      { status: 500 },
    );
  }
}
