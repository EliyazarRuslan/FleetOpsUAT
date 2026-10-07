import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { RATE_TAB_LABEL_MAX, RATE_TABS } from '@/lib/limousineRates';
import { isMissingTable, LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';

const MISSING_TABS_TABLE = 'Renaming tabs is not set up yet — run scripts/add-limousine-rate-tabs-table.ts';

/** GET — every Rates tab with its current label (defaults until renamed, or
 *  while the table does not exist yet). */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    let stored = new Map<string, string>();
    try {
      const pool = await getReadPool();
      const result = await pool.request().query<{ tab_key: string; label: string }>('SELECT tab_key, label FROM dbo.fc_limousine_rate_tabs');
      stored = new Map(result.recordset.map((r) => [r.tab_key, r.label]));
    } catch (error) {
      if (!isMissingTable(error)) throw error;
    }
    return NextResponse.json({ success: true, data: RATE_TABS.map((t) => ({ key: t.key, label: stored.get(t.key) ?? t.defaultLabel })) });
  } catch (error) {
    console.error('[limousine rate-tabs GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load rate tabs' }, { status: 500 });
  }
}

const putSchema = z.object({
  key: z.enum(RATE_TABS.map((t) => t.key) as [string, ...string[]]),
  label: z.string().trim().min(1, 'Tab name is required').max(RATE_TAB_LABEL_MAX, `Tab name must be ${RATE_TAB_LABEL_MAX} characters or fewer`)
    .regex(/^[^\r\n]+$/, 'Tab name must be one line').transform((v) => v.replace(/\s+/g, ' ')),
});

/** PUT { key, label } — rename a Rates tab. */
export async function PUT(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid tab name' }, { status: 400 });
    const { key, label } = parsed.data;

    const pool = await getPool();
    await pool.request()
      .input('key', sql.NVarChar(30), key)
      .input('label', sql.NVarChar(RATE_TAB_LABEL_MAX), label)
      .input('sort', sql.Int, RATE_TABS.findIndex((t) => t.key === key) + 1)
      .input('updated_by', sql.Int, user.userId)
      .query(`
        MERGE dbo.fc_limousine_rate_tabs WITH (HOLDLOCK) AS t
        USING (SELECT @key AS tab_key) AS s ON t.tab_key = s.tab_key
        WHEN MATCHED THEN UPDATE SET label = @label, updated_by = @updated_by, updated_at = GETDATE()
        WHEN NOT MATCHED THEN INSERT (tab_key, label, sort_order, updated_by) VALUES (@key, @label, @sort, @updated_by);
      `);

    logActionAudit(user, {
      action: 'UPDATE', module: 'limousine', recordTable: 'fc_limousine_rate_tabs', recordId: key,
      fieldName: 'label', newValue: label, summary: `Renamed the ${key.toLowerCase()} rates tab to "${label}"`,
    }).catch((e) => console.error('[limousine rate-tabs PUT] audit failed:', e));

    return NextResponse.json({ success: true, data: { key, label } });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_TABS_TABLE }, { status: 503 });
    console.error('[limousine rate-tabs PUT]', error);
    return NextResponse.json({ success: false, error: 'Failed to rename tab' }, { status: 500 });
  }
}
