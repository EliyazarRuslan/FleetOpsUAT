import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    // Open to every logged-in user pre-v2, so no legacyRoles.
    await requireModuleView(request, 'customers');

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

    const whereCust = where ? where.replace(/customer_name|customer_code/g, (m) => `c.${m}`) : '';
    const [result, countResult] = await Promise.all([
      req.query(`
        SELECT c.id, c.customer_code, c.customer_name, c.address, c.phone, c.company_phone, c.email,
               c.agreement_count, c.earliest_start, c.latest_end, c.agreements, c.salesman,
               r.reg_nos AS asset_registration_nos
        FROM fc_customers c
        OUTER APPLY (
          SELECT STRING_AGG(asset_registration_no, ', ') WITHIN GROUP (ORDER BY asset_registration_no) AS reg_nos
          FROM fc_agreements
          WHERE customer_code = c.customer_code AND asset_registration_no IS NOT NULL AND asset_registration_no <> ''
        ) r
        ${whereCust}
        ORDER BY c.customer_name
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
      assetRegistrationNos: r.asset_registration_nos,
    }));

    return NextResponse.json({ success: true, data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
