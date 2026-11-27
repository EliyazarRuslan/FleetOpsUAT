import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { RATE_LOG_SOURCES, rateLogSearchTokens, type RateLogEntry, type RateLogSource } from '@/lib/limousineRateLog';
import { isMissingTable } from '@/server/limousineOptions';
import { MISSING_RATE_LOG_TABLE } from '@/server/limousineRateLog';

const querySchema = z.object({
  q: z.string().max(400).default(''),
  source: z.enum(RATE_LOG_SOURCES).optional(),
  limit: z.coerce.number().int().min(1).max(2000).default(200),
});

type Row = { id: string; batch_id: string; source: RateLogSource; item_path: string; old_value: string | null; new_value: string | null; changed_by_name: string | null; changed_at_utc: string };

/** GET ?q=&source=GENERAL|SUBCON&limit= — Rate Log entries, newest first.
 *  q: every word must appear in the item path or the name of who changed it
 *  ("general rate normal period 44 seater transfer standard").
 *  Also returns the distinct item paths logged (for search suggestions). */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const params = request.nextUrl.searchParams;
    const parsed = querySchema.safeParse({ q: params.get('q') ?? undefined, source: params.get('source') || undefined, limit: params.get('limit') ?? undefined });
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid search' }, { status: 400 });
    const { q, source, limit } = parsed.data;

    const pool = await getReadPool();
    const req = pool.request().input('limit', sql.Int, limit + 1).input('source', sql.VarChar(20), source ?? null);
    // Words are letters/digits only, so they carry no LIKE wildcards.
    const words = rateLogSearchTokens(q).map((w, i) => {
      req.input(`w${i}`, sql.NVarChar(420), `%${w}%`);
      return `AND CONCAT(item_path, N' ', changed_by_name) LIKE @w${i}`;
    });
    const result = await req.query<Row>(`
      SELECT TOP (@limit) CAST(id AS VARCHAR(20)) AS id, CAST(batch_id AS VARCHAR(36)) AS batch_id, source, item_path, old_value, new_value, changed_by_name, CONVERT(VARCHAR(33), changed_at, 126) AS changed_at_utc
      FROM dbo.fc_limousine_rate_change_log
      WHERE (@source IS NULL OR source = @source) ${words.join(' ')}
      ORDER BY changed_at DESC, id DESC
    `);
    const items = await pool.request().query<{ item_path: string }>(
      'SELECT TOP (2000) item_path FROM dbo.fc_limousine_rate_change_log GROUP BY item_path ORDER BY item_path',
    );
    const rows = result.recordset.slice(0, limit);
    const data: RateLogEntry[] = rows.map((r) => ({
      id: r.id, batchId: r.batch_id, source: r.source, path: r.item_path,
      oldValue: r.old_value ?? '', newValue: r.new_value ?? '', changedBy: r.changed_by_name ?? '',
      // Stored as UTC (SYSUTCDATETIME), read as ISO text: the pool reads DATETIME2 as local time.
      changedAt: `${r.changed_at_utc}Z`,
    }));
    return NextResponse.json({ success: true, data, more: result.recordset.length > limit, items: items.recordset.map((r) => r.item_path) });
  } catch (error) {
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_RATE_LOG_TABLE }, { status: 503 });
    console.error('[limousine rate-log GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load the Rate Log' }, { status: 500 });
  }
}
