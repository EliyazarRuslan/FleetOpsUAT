import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { HOLIDAY_NAME_MAX, PUBLIC_HOLIDAYS_MODULE } from '@/lib/publicHolidays';
import { isMissingTable } from '@/server/limousineOptions';
import type { Role } from '@/types/auth';

// The COMPANY-WIDE public holiday list — the same rows breakdown-roster
// payouts, timesheets, detailing carry-forward and limousine pricing read.
// Maintained at Admin → Public Holidays.

/** Pre-v2 allowlist for adding / removing holidays. */
const HOLIDAY_EDIT_ROLES: Role[] = ['super_admin', 'branch_manager'];
const MISSING_TABLE = 'The public holiday list is not set up yet — run scripts/add-job-carry-forward.ts';
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** GET — every public holiday, oldest first, dates as 'YYYY-MM-DD'. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const pool = await getReadPool();
    const result = await pool.request().query<{ id: number; date: string; name: string }>(
      'SELECT id, CONVERT(varchar(10), holiday_date, 23) AS date, name FROM fc_public_holidays ORDER BY holiday_date',
    );
    return NextResponse.json({ success: true, data: result.recordset });
  } catch (error) {
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_TABLE }, { status: 503 });
    console.error('[public-holidays GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load public holidays' }, { status: 500 });
  }
}

const postSchema = z.object({
  date: z.string().regex(YMD_RE, 'Date must be YYYY-MM-DD'),
  name: z.string().trim().min(1, 'Holiday name is required').max(HOLIDAY_NAME_MAX).regex(/^[^\r\n]+$/, 'Name must be one line')
    .transform((v) => v.replace(/\s+/g, ' ')),
});

/** POST { date, name } — add a public holiday (one per date). */
export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, PUBLIC_HOLIDAYS_MODULE, 'edit', { legacyRoles: HOLIDAY_EDIT_ROLES });
    const parsed = postSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid holiday' }, { status: 400 });
    const { date, name } = parsed.data;

    const pool = await getPool();
    const inserted = await pool.request()
      .input('date', sql.VarChar(10), date)
      .input('name', sql.NVarChar(HOLIDAY_NAME_MAX), name)
      .query<{ id: number; date: string; name: string; existing: string | null }>(`
        DECLARE @existing NVARCHAR(100) = (SELECT name FROM fc_public_holidays WHERE holiday_date = CONVERT(date, @date, 23));
        IF @existing IS NULL
          INSERT INTO fc_public_holidays (holiday_date, name)
          OUTPUT INSERTED.id, CONVERT(varchar(10), INSERTED.holiday_date, 23) AS date, INSERTED.name, CAST(NULL AS NVARCHAR(100)) AS existing
          VALUES (CONVERT(date, @date, 23), @name);
        ELSE
          SELECT CAST(NULL AS INT) AS id, @date AS date, @name AS name, @existing AS existing;
      `);
    const row = inserted.recordset[0];
    if (row?.existing) return NextResponse.json({ success: false, error: `${date} is already a public holiday (${row.existing})` }, { status: 409 });

    logActionAudit(user, {
      action: 'CREATE', module: PUBLIC_HOLIDAYS_MODULE, recordTable: 'fc_public_holidays', recordId: String(row.id),
      summary: `Added public holiday ${date} "${name}"`,
    }).catch((e) => console.error('[public-holidays POST] audit failed:', e));

    return NextResponse.json({ success: true, data: { id: row.id, date: row.date, name: row.name } }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_TABLE }, { status: 503 });
    console.error('[public-holidays POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to add public holiday' }, { status: 500 });
  }
}

/** DELETE ?id= — remove a public holiday. */
export async function DELETE(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, PUBLIC_HOLIDAYS_MODULE, 'edit', { legacyRoles: HOLIDAY_EDIT_ROLES });
    const id = z.coerce.number().int().positive().safeParse(request.nextUrl.searchParams.get('id'));
    if (!id.success) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const pool = await getPool();
    const removed = await pool.request()
      .input('id', sql.Int, id.data)
      .query<{ date: string; name: string }>('DELETE FROM fc_public_holidays OUTPUT CONVERT(varchar(10), DELETED.holiday_date, 23) AS date, DELETED.name WHERE id = @id');
    const row = removed.recordset[0];
    if (!row) return NextResponse.json({ success: false, error: 'Public holiday not found' }, { status: 404 });

    logActionAudit(user, {
      action: 'DELETE', module: PUBLIC_HOLIDAYS_MODULE, recordTable: 'fc_public_holidays', recordId: String(id.data),
      oldValue: `${row.date} ${row.name}`, summary: `Removed public holiday ${row.date} "${row.name}"`,
    }).catch((e) => console.error('[public-holidays DELETE] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_TABLE }, { status: 503 });
    console.error('[public-holidays DELETE]', error);
    return NextResponse.json({ success: false, error: 'Failed to remove public holiday' }, { status: 500 });
  }
}
