import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const search = url.searchParams.get('q')?.trim() ?? '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1'));
    const limit = Math.min(200, Math.max(10, parseInt(url.searchParams.get('limit') ?? '100')));
    const offset = (page - 1) * limit;

    const pool = await getReadPool();
    const req = pool.request();

    let where = '';
    if (search) {
      req.input('q', sql.VarChar(100), `%${search}%`);
      where = 'WHERE customer_name LIKE @q OR customer_code LIKE @q';
    }

    // Count + data in parallel
    const countReq = pool.request();
    if (search) countReq.input('q', sql.VarChar(100), `%${search}%`);

    const [result, countResult] = await Promise.all([
      req.query(`
        SELECT id, customer_code, customer_name, address, phone, company_phone, email,
               agreement_count, earliest_start, latest_end, agreements, salesman
        FROM fc_customers
        ${where}
        ORDER BY customer_name
        OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY
      `),
      countReq.query(`SELECT COUNT(*) AS total FROM fc_customers ${where}`),
    ]);

    const total = countResult.recordset[0]?.total || 0;

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      code: r.customer_code,
      name: r.customer_name,
      address: r.address,
      phone: r.phone || r.company_phone,
      email: r.email,
      agreementCount: r.agreement_count,
      agreementList: r.agreements,
      earliestStart: r.earliest_start,
      latestEnd: r.latest_end,
      salesman: r.salesman,
    }));

    return NextResponse.json({ success: true, data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
