import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';
import { hasBackToBackTable } from '@/server/backToBack/schema';
import { RENTAL_SECTION_SQL_LIST } from '@/lib/rentalState';
import {
  buildCompletedJobsSql,
  mapCompletedJobRow,
  type CompletedJobRow,
} from '@/server/detailing/completedJobsQuery';

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    await requireModuleView(request, 'detailing');

    const url = new URL(request.url);
    const from = url.searchParams.get('from'); // YYYY-MM-DD
    const to = url.searchParams.get('to');     // YYYY-MM-DD
    const search = url.searchParams.get('q') || '';
    const pic = url.searchParams.get('pic') || '';
    const b2bOnly = url.searchParams.get('b2b') === '1';
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
    const pageSize = 30;
    const offset = (page - 1) * pageSize;

    const pool = await getReadPool();
    const reqList = pool.request();
    const reqCount = pool.request();

    // Completed detailing/servicing jobs only. The rental section (Open /
    // Close Rental, Safekeeping, legacy RETURNS) lives
    // on the rentals pages; recovery/breakdown (BREAKDOWN / CRSR) lives on
    // Recovery Completed.
    const dCond: string[] = [
      "j.status = 'COMPLETED'",
      `(j.time_slot IS NULL OR j.time_slot NOT IN (${RENTAL_SECTION_SQL_LIST}, 'BREAKDOWN'))`,
      "(j.detail_id IS NULL OR j.detail_id NOT LIKE 'CRSR%')",
    ];

    const bind = (name: string, value: string) => {
      reqList.input(name, sql.VarChar(100), value);
      reqCount.input(name, sql.VarChar(100), value);
    };

    if (from) {
      bind('from', from);
      dCond.push('j.job_date >= @from');
    }
    if (to) {
      bind('to', to);
      dCond.push('j.job_date <= @to');
    }
    if (search) {
      bind('q', `%${search}%`);
      dCond.push('(j.vehicle_number LIKE @q OR j.company LIKE @q OR j.job_scope LIKE @q OR j.username LIKE @q OR j.detail_id LIKE @q)');
    }
    if (pic) {
      bind('pic', `%${pic}%`);
      dCond.push('j.job_pic LIKE @pic');
    }

    // Back-To-Back only: the job is the source (R) or the B job of a ledger row.
    // Ignored while the table is not migrated.
    if (b2bOnly && (await hasBackToBackTable(pool))) {
      dCond.push(
        'EXISTS (SELECT 1 FROM fc_back_to_back b2b WHERE b2b.source_job_id = j.id OR b2b.b_job_id = j.id)',
      );
    }

    // One row per job: CCR claims are aggregated per job (see completedJobsQuery).
    const { listSql, countSql } = buildCompletedJobsSql(dCond.join(' AND '));

    reqList.input('offset', sql.Int, offset);
    reqList.input('pageSize', sql.Int, pageSize);

    const [listResult, countResult] = await Promise.all([
      reqList.query<CompletedJobRow>(listSql),
      reqCount.query<{ cnt: number }>(countSql),
    ]);

    const total = countResult.recordset[0]?.cnt ?? 0;

    const rows = listResult.recordset.map(mapCompletedJobRow);

    return NextResponse.json({
      success: true,
      data: rows,
      pagination: { page, total, pages: Math.ceil(total / pageSize) },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[detailing-completed] failed:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load completed jobs' },
      { status: 500 },
    );
  }
}
