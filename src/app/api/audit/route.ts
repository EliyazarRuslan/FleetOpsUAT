import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError, requireRole } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { buildAuditWhere } from './buildWhere';
import { auditRecordHref, recordLabel, refKey, resolveRecordRefs } from './recordRefs';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalise a `from`/`to` query value to an ISO timestamp.
 *
 * A date-only value snaps to the edge the caller asked for: `from` to the start
 * of that day, `to` to the start of the *next* day, so the exclusive upper
 * bound in the WHERE clause still includes the requested day. Boundaries are
 * interpreted as UTC, matching the `useUTC` default the mssql driver reads
 * `created_at` back with.
 */
function parseBoundary(raw: string, edge: 'from' | 'to'): string {
  if (DATE_ONLY.test(raw)) {
    const day = new Date(`${raw}T00:00:00.000Z`);
    if (Number.isNaN(day.getTime())) throw new RangeError(`Invalid ${edge} date`);
    if (edge === 'to') day.setUTCDate(day.getUTCDate() + 1);
    return day.toISOString();
  }
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) throw new RangeError(`Invalid ${edge} date`);
  return at.toISOString();
}

const querySchema = z.object({
  module: z.string().trim().max(50).default(''),
  userId: z.string().trim().regex(/^\d*$/, 'userId must be numeric').max(12).default(''),
  q: z.string().trim().max(100).default(''),
  user: z.string().trim().max(100).default(''),
  action: z.enum(['CREATE', 'UPDATE', 'DELETE']).optional(),
  from: z.string().trim().min(1).optional(),
  to: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

type AuditRowOut = { record_table: string | null; record_id: string | null } & Record<string, unknown>;

/** Additive fields: a readable record label and where the record opens. */
function withRecordRef(row: AuditRowOut, refs: Awaited<ReturnType<typeof resolveRecordRefs>>) {
  const ref = row.record_table && row.record_id ? refs.get(refKey(row.record_table, row.record_id)) : undefined;
  return {
    ...row,
    record_label: recordLabel(ref),
    record_href: auditRecordHref(row.record_table, row.record_id, ref),
  };
}

export async function GET(request: NextRequest) {
  try {
    // The audit log spans every module, so it stays a system surface rather
    // than a grantable module.
    await requireRole(request, ['super_admin']);

    const url = new URL(request.url);
    const raw = Object.fromEntries(url.searchParams.entries());
    const parsed = querySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid query' },
        { status: 400 },
      );
    }

    const { module: mod, userId, q, user, action, page } = parsed.data;
    const from = parsed.data.from ? parseBoundary(parsed.data.from, 'from') : undefined;
    const to = parsed.data.to ? parseBoundary(parsed.data.to, 'to') : undefined;

    const limit = 50;
    const offset = (page - 1) * limit;

    const pool = await getReadPool();
    const filters = { module: mod, userId, search: q, user, action, from, to };

    const req = pool.request();
    const where = buildAuditWhere(req, filters);

    const countReq = pool.request();
    // Re-run the same builder so count-query bind names match the WHERE clause
    // it executes against. Returned WHERE is identical to `where`.
    buildAuditWhere(countReq, filters);

    const [result, countResult] = await Promise.all([
      // Page first, then resolve the actor's current display name — stored
      // user_name is often the email, and names change after the fact.
      req.query(`
        SELECT a.id, a.user_id, a.user_email, a.user_name, a.action, a.module, a.record_table, a.record_id,
               a.field_name, a.old_value, a.new_value, a.summary, a.created_at,
               COALESCE(
                 NULLIF(LTRIM(RTRIM(u.full_name)), ''),
                 (SELECT TOP 1 NULLIF(LTRIM(RTRIM(ue.full_name)), '') FROM users ue WHERE ue.email = a.user_email),
                 (SELECT TOP 1 NULLIF(LTRIM(RTRIM(mu.full_name)), '') FROM mobile_users mu WHERE mu.email = a.user_email)
               ) AS user_display_name,
               -- Most writers never stored old_value; the field's previous
               -- logged value is the "before" for this change.
               COALESCE(a.old_value, prev.new_value) AS before_value,
               CASE WHEN a.old_value IS NULL AND prev.new_value IS NOT NULL THEN 1 ELSE 0 END AS before_inferred
        FROM (
          SELECT id, user_id, user_email, user_name, action, module, record_table, record_id,
                 field_name, old_value, new_value, summary, created_at
          FROM fc_audit_log
          ${where}
          ORDER BY created_at DESC
          OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY
        ) a
        LEFT JOIN users u ON u.id = a.user_id
        OUTER APPLY (
          SELECT TOP 1 p.new_value
          FROM fc_audit_log p
          WHERE a.old_value IS NULL AND a.field_name IS NOT NULL
            AND p.record_table = a.record_table AND p.record_id = a.record_id
            AND p.field_name = a.field_name
            AND (p.created_at < a.created_at OR (p.created_at = a.created_at AND p.id < a.id))
          ORDER BY p.created_at DESC, p.id DESC
        ) prev
        ORDER BY a.created_at DESC
      `),
      countReq.query(`SELECT COUNT(*) AS total FROM fc_audit_log ${where}`),
    ]);

    const total = countResult.recordset[0]?.total || 0;
    const rows = result.recordset as AuditRowOut[];
    const refs = await resolveRecordRefs(pool, rows);

    return NextResponse.json({
      success: true,
      data: rows.map((row) => withRecordRef(row, refs)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    if (err instanceof RangeError) {
      return NextResponse.json({ success: false, error: err.message }, { status: 400 });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
