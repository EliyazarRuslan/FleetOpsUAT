import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { buildAuditWhere } from './buildWhere';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const mod = url.searchParams.get('module') || '';
    const userId = url.searchParams.get('userId') || '';
    const search = url.searchParams.get('q') || '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1'));
    const limit = 50;
    const offset = (page - 1) * limit;

    const pool = await getReadPool();
    const filters = { module: mod, userId, search };

    const req = pool.request();
    const where = buildAuditWhere(req, filters);

    const countReq = pool.request();
    // Re-run the same builder so count-query bind names match the WHERE clause
    // it executes against. Returned WHERE is identical to `where`.
    buildAuditWhere(countReq, filters);

    const [result, countResult] = await Promise.all([
      req.query(`
        SELECT id, user_id, user_email, user_name, action, module, record_table, record_id,
               field_name, old_value, new_value, summary, created_at
        FROM fc_audit_log
        ${where}
        ORDER BY created_at DESC
        OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY
      `),
      countReq.query(`SELECT COUNT(*) AS total FROM fc_audit_log ${where}`),
    ]);

    const total = countResult.recordset[0]?.total || 0;

    return NextResponse.json({
      success: true,
      data: result.recordset,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
