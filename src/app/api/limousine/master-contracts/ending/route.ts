import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { CONTRACT_NOTICE_DAYS, contractDaysLeft, type EndingContract } from '@/lib/limousineContractNotice';
import { isMissingTable } from '@/server/limousineOptions';

const SG_YMD = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' });
const sgToday = () => SG_YMD.format(new Date());

type Row = { period_id: string; account_id: string; account_code: string | null; company_name: string | null; first_name: string | null; last_name: string | null; effective_from: string; effective_to: string };

/** GET — Master contracts ending within the next 14 days (today included), soonest
 *  first. A contract already followed by a later one for the same account is
 *  renewed, so it is left out. Empty when there are none. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const today = sgToday();
    const pool = await getReadPool();
    const result = await pool.request()
      .input('today', sql.VarChar(10), today)
      .input('days', sql.Int, CONTRACT_NOTICE_DAYS)
      .query<Row>(`
        SELECT CAST(m.id AS VARCHAR(36)) AS period_id, CAST(m.account_id AS VARCHAR(36)) AS account_id,
               a.account_code, a.company_name, a.first_name, a.last_name,
               CONVERT(varchar(10), m.effective_from, 23) AS effective_from, CONVERT(varchar(10), m.effective_to, 23) AS effective_to
        FROM dbo.fc_limousine_account_master_rates m
        LEFT JOIN dbo.Limousine a ON a.id = m.account_id
        WHERE m.effective_to >= CONVERT(date, @today, 23)
          AND m.effective_to < DATEADD(day, @days, CONVERT(date, @today, 23))
          AND NOT EXISTS (
            SELECT 1 FROM dbo.fc_limousine_account_master_rates n
            WHERE n.account_id = m.account_id AND n.id <> m.id AND n.effective_from > m.effective_to
          )
        ORDER BY m.effective_to, a.account_code
      `);
    const data: EndingContract[] = result.recordset.map((r) => {
      const person = `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim();
      return {
        periodId: r.period_id.toLowerCase(), accountId: r.account_id.toLowerCase(),
        accountName: r.account_code || r.company_name || person || 'Unknown account',
        from: r.effective_from, to: r.effective_to, daysLeft: contractDaysLeft(r.effective_to, today),
      };
    });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    // Not set up on this server: nothing to notify.
    if (isMissingTable(error)) return NextResponse.json({ success: true, data: [] });
    console.error('[limousine master-contracts ending GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load ending Master contracts' }, { status: 500 });
  }
}
