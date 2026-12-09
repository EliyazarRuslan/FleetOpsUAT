import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { buildMonthToDate, monthToDateSpan, type MtdBookingRow, type MtdChauffeurRow, type MtdWorkshopSpell } from '@/lib/limousineMonthToDate';
import { isMissingTable } from '@/server/limousineOptions';
import { MISSING_CHAUFFEUR_TABLES } from '@/server/chauffeurJobs';
import { IN_HOUSE_CAR_VEHICLE_TYPES } from '@/app/(dashboard)/limousine/_lib/newJob';

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be YYYY-MM');

const SG_YMD = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' });
const sgToday = () => SG_YMD.format(new Date());

/** Optional source: an empty list when its table is not set up on this server. */
async function optional<T>(query: Promise<{ recordset: T[] }>, label: string): Promise<T[]> {
  try {
    return (await query).recordset;
  } catch (error) {
    if (isMissingTable(error)) {
      console.error(`[limousine analytics month-to-date] ${label} table missing — counted as empty`);
      return [];
    }
    throw error;
  }
}

/** GET ?month=YYYY-MM (default: this month, Singapore) — Month-To-Date job mix,
 *  GBCR driver utilisation (44-hour week) and in-house car usage. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const today = sgToday();
    const parsed = monthSchema.safeParse(request.nextUrl.searchParams.get('month') || today.slice(0, 7));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message }, { status: 400 });
    const month = parsed.data;
    const { from, to } = monthToDateSpan(month, today);
    const last = to ?? from;

    const pool = await getReadPool();
    const req = () => pool.request().input('from', sql.VarChar(10), from).input('to', sql.VarChar(10), last);
    const [bookings, chauffeurJobs, options, holidays, workshop] = await Promise.all([
      // Jobs overlapping the span (a Disposal can start the month before).
      req().query<MtdBookingRow>(`
        SELECT assetnum, CONVERT(varchar(10), start_date, 23) AS start_date, CONVERT(varchar(10), end_date, 23) AS end_date, status, notes
        FROM bookings
        WHERE start_date <= CONVERT(date, @to, 23) AND end_date >= DATEADD(day, -1, CONVERT(date, @from, 23))
      `),
      // The day before too: an overnight job runs into the 1st.
      req().query<MtdChauffeurRow>(`
        SELECT CONVERT(varchar(10), job_date, 23) AS jobDate, start_time AS startTime, end_time AS endTime, driver_name AS driverName, status, job_type AS jobType
        FROM dbo.fc_chauffeur_jobs
        WHERE job_date BETWEEN DATEADD(day, -1, CONVERT(date, @from, 23)) AND CONVERT(date, @to, 23)
      `),
      optional(pool.request().query<{ kind: string; name: string }>(
        "SELECT kind, name FROM dbo.fc_limousine_options WHERE kind IN ('DRIVER', 'VEHICLE')",
      ), 'fc_limousine_options'),
      optional(req().query<{ date: string }>(
        'SELECT CONVERT(varchar(10), holiday_date, 23) AS date FROM fc_public_holidays WHERE holiday_date BETWEEN CONVERT(date, @from, 23) AND CONVERT(date, @to, 23)',
      ), 'fc_public_holidays'),
      // WORKSHOP spells (stored UTC) as Singapore dates.
      optional(req().query<MtdWorkshopSpell>(`
        SELECT v.vehicle_number AS plate,
               CONVERT(varchar(10), DATEADD(hour, 8, s.effective_at), 23) AS [from],
               CONVERT(varchar(10), DATEADD(hour, 8, s.expires_at), 23) AS [to]
        FROM vehicle_statuses s
        JOIN vehicles v ON v.id = s.vehicle_id
        WHERE s.code = 'WORKSHOP'
          AND CONVERT(date, DATEADD(hour, 8, s.effective_at)) <= CONVERT(date, @to, 23)
          AND (s.expires_at IS NULL OR CONVERT(date, DATEADD(hour, 8, s.expires_at)) >= CONVERT(date, @from, 23))
      `), 'vehicle_statuses'),
    ]);

    const data = buildMonthToDate({
      month, today,
      bookings: bookings.recordset,
      chauffeurJobs: chauffeurJobs.recordset,
      drivers: options.filter((o) => o.kind === 'DRIVER').map((o) => o.name),
      cars: options.filter((o) => o.kind === 'VEHICLE').map((o) => o.name),
      carTypes: IN_HOUSE_CAR_VEHICLE_TYPES,
      holidays: holidays.map((h) => h.date),
      workshop,
    });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_CHAUFFEUR_TABLES }, { status: 503 });
    console.error('[limousine analytics month-to-date GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load Month-To-Date analytics' }, { status: 500 });
  }
}
