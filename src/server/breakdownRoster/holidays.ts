import { getReadPool, sql } from '@/lib/db';

/** Public-holiday dates (yyyy-mm-dd) between two inclusive dates, from fc_public_holidays. */
export async function loadHolidaySet(from: string, to: string): Promise<Set<string>> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query<{ d: string }>(`
      SELECT CONVERT(varchar(10), holiday_date, 23) AS d
      FROM fc_public_holidays
      WHERE holiday_date BETWEEN @from AND @to
    `);
  return new Set(result.recordset.map((r) => r.d));
}
