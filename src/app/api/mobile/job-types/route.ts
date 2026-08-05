import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * GET /api/mobile/job-types?category=DETAILING|RECOVERY
 *
 * The scope suggestions the mobile create forms offer, mirroring the web
 * /api/settings/job-types list so both surfaces show the same admin-curated
 * options. Read-only: the web route owns fc_job_types' schema and seeding, so
 * a missing table here means "nothing configured yet", not "create it".
 *
 * Defaults to RECOVERY — the mobile caller for this list is the SRT's
 * Report Recovery form.
 */

const categorySchema = z.enum(['DETAILING', 'RECOVERY']).default('RECOVERY');

interface JobTypeDto {
  id: number;
  label: string;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const parsed = categorySchema.safeParse(
      request.nextUrl.searchParams.get('category') ?? undefined,
    );
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid category' },
        { status: 400 },
      );
    }

    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('category', sql.NVarChar(20), parsed.data)
      .query<{ id: number; label: string }>(
        'SELECT id, label FROM fc_job_types WHERE category = @category ORDER BY sort_order, label',
      );

    const data: JobTypeDto[] = result.recordset.map((r) => ({
      id: Number(r.id),
      label: String(r.label),
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[mobile/job-types]', error);
    // fc_job_types is created lazily by the web settings route; until an admin
    // has opened that page it may not exist yet. That alone is an empty list —
    // the form falls back to free text. Any other failure is a real 500.
    if (isMissingTableError(error)) {
      return NextResponse.json({ success: true, data: [] });
    }
    return NextResponse.json(
      { success: false, error: 'Failed to load job types' },
      { status: 500 },
    );
  }
}

/** SQL Server raises error 208 "Invalid object name" for a table that does
 *  not exist. Matched on the number, not the message text. */
function isMissingTableError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'number' in error &&
    (error as { number?: unknown }).number === 208
  );
}
