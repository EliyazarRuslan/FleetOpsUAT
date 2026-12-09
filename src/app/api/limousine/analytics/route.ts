import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { writeWorkbook, type SheetSpec } from '@/lib/spreadsheet';
import { isMissingTable } from '@/server/limousineOptions';
import { MISSING_CHAUFFEUR_TABLES } from '@/server/chauffeurJobs';
import { buildLimousineAnalytics, type LimousineBookingAnalyticsRow } from '@/lib/limousineAnalytics';
import type { ChauffeurJob } from '@/lib/chauffeurJobs';

type ChauffeurAnalyticsRow = Pick<ChauffeurJob, 'jobDate' | 'startTime' | 'endTime' | 'driverName' | 'status'>;

const MONTH_LONG = new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' });

const exportSchema = z.object({
  year: z.number().int().min(2000).max(9999),
  report: z.enum(['drivers', 'cars']),
  driverView: z.enum(['total', 'limousine', 'chauffeur']),
  months: z.array(z.number().int().min(1).max(12)).max(12),
  names: z.array(z.string().trim().min(1).max(200)).max(500),
});

async function loadAnalytics() {
  const pool = await getReadPool();
  const [bookings, chauffeurJobs] = await Promise.all([
    pool.request().query<LimousineBookingAnalyticsRow>(`
      SELECT assetnum,
             CONVERT(varchar(10), start_date, 23) AS start_date,
             CONVERT(varchar(10), end_date, 23) AS end_date,
             status, notes
      FROM bookings
      WHERE start_date <= CONVERT(date, GETDATE())
    `),
    pool.request().query<ChauffeurAnalyticsRow>(`
      SELECT CONVERT(varchar(10), job_date, 23) AS jobDate,
             start_time AS startTime, end_time AS endTime,
             driver_name AS driverName, status
      FROM dbo.fc_chauffeur_jobs
      WHERE job_date <= CONVERT(date, GETDATE())
    `),
  ]);
  return buildLimousineAnalytics(bookings.recordset, chauffeurJobs.recordset);
}

function exportSheet(
  data: Awaited<ReturnType<typeof loadAnalytics>>,
  options: z.infer<typeof exportSchema>,
): SheetSpec {
  const source = options.report === 'cars'
    ? data.cars
    : data.drivers.filter((row) => row.source === options.driverView);
  const months = Array.from(new Set(options.months)).sort((a, b) => a - b);
  const names = new Set(options.names);
  const monthSet = new Set(months);
  const grouped = new Map<string, Map<number, number>>();
  for (const row of source) {
    const month = Number(row.month.slice(5, 7));
    if (!row.month.startsWith(`${options.year}-`) || !monthSet.has(month) || !names.has(row.name)) continue;
    const current = grouped.get(row.name) ?? new Map<number, number>();
    current.set(month, (current.get(month) ?? 0) + row.hours);
    grouped.set(row.name, current);
  }
  const monthLabels = months.map((month) => MONTH_LONG.format(new Date(Date.UTC(2020, month - 1, 1))));
  const header = [options.report === 'cars' ? 'Car' : 'Driver', ...monthLabels, 'Total'];
  const body = Array.from(grouped.entries())
    .sort(([a], [b]) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
    .map(([name, monthly]) => {
      const values = months.map((month) => Math.round((monthly.get(month) ?? 0) * 100) / 100);
      return [name, ...values, Math.round(values.reduce((sum, hours) => sum + hours, 0) * 100) / 100];
    });
  return {
    name: options.report === 'cars' ? 'Car hours' : 'Driver hours',
    rows: [
      [`${options.year} monthly completed-job hours`],
      [options.report === 'cars' ? 'Car hours' : `Driver hours — ${options.driverView}`],
      [],
      header,
      ...body,
    ],
    widths: [30, ...months.map(() => 16), 16],
  };
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    return NextResponse.json({ success: true, data: await loadAnalytics() });
  } catch (error) {
    if (isMissingTable(error)) {
      return NextResponse.json({ success: false, error: MISSING_CHAUFFEUR_TABLES }, { status: 503 });
    }
    console.error('[limousine analytics GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load limousine analytics' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const parsed = exportSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid export options' }, { status: 400 });
    }

    const workbook = await writeWorkbook([exportSheet(await loadAnalytics(), parsed.data)]);
    const filename = `limousine-${parsed.data.report}-hours-${parsed.data.year}.xlsx`;
    return new NextResponse(new Uint8Array(workbook), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (isMissingTable(error)) {
      return NextResponse.json({ success: false, error: MISSING_CHAUFFEUR_TABLES }, { status: 503 });
    }
    console.error('[limousine analytics export]', error);
    return NextResponse.json({ success: false, error: 'Failed to export limousine analytics' }, { status: 500 });
  }
}
