import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const module = url.searchParams.get('module') || '';
    const userId = url.searchParams.get('userId') || '';
    const search = url.searchParams.get('q') || '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1'));
    const limit = 50;
    const offset = (page - 1) * limit;

    const pool = await getReadPool();
    const req = pool.request();
    const conditions: string[] = [];
    let pi = 0;

    if (module) { req.input(`m${pi}`, sql.VarChar(50), module); conditions.push(`module = @m${pi}`); pi++; }
    if (userId) { req.input(`u${pi}`, sql.Int, parseInt(userId)); conditions.push(`user_id = @u${pi}`); pi++; }
    if (search) { req.input(`q${pi}`, sql.VarChar(100), `%${search}%`); conditions.push(`(record_id LIKE @q${pi} OR summary LIKE @q${pi} OR user_name LIKE @q${pi} OR field_name LIKE @q${pi})`); pi++; }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countReq = pool.request();
    if (module) countReq.input('m0', sql.VarChar(50), module);
    if (userId) countReq.input('u1', sql.Int, parseInt(userId));
    if (search) countReq.input('q2', sql.VarChar(100), `%${search}%`);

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
