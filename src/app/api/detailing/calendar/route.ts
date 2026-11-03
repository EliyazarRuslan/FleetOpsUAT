import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';
import { monthSg } from '@/lib/sgTime';
import { getEffectiveSlotLimits } from '@/server/detailing/slotCapacity';
import {
  MONTH_PATTERN,
  monthEnd,
  monthStart,
  countsAsOpen,
  type CalendarDay,
} from '@/app/(dashboard)/command-center/_lib/calendar';
import { countsTowardBoard, laneOf } from '@/app/(dashboard)/command-center/_lib/boardCounts';

/**
 * Month roll-up behind the Command Center calendar view: one row per day that
 * has jobs, with the per-lane counts the grid draws its fill bars from.
 *
 * Counting rule (shared: _lib/boardCounts) — `total` and `bySlot` exclude CANCELLED jobs, because a
 * cancelled row leaves the board and frees its slot (see the POST capacity
 * guard in ../route.ts). A day with five cancellations is an empty day, not a
 * busy one. The cancelled count is still reported under `statuses` so the cell
 * can show it. `total` therefore equals `statuses.completed + statuses.outstanding`.
 * `statuses.open` (additive) counts jobs still to do — see `countsAsOpen` — and
 * drives the calendar's "still open on a past day" flag.
 *
 * Days with no jobs at all are omitted; the client fills the grid.
 */

const querySchema = z.object({
  month: z.string().trim().regex(MONTH_PATTERN, 'month must be YYYY-MM').optional(),
});

interface DayAccumulator {
  total: number;
  bySlot: Record<string, number>;
  statuses: { completed: number; outstanding: number; cancelled: number; open: number };
}

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'detailing');

    const url = new URL(request.url);
    const parsed = querySchema.safeParse({ month: url.searchParams.get('month') ?? undefined });
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid month' },
        { status: 400 },
      );
    }
    const month = parsed.data.month ?? monthSg();

    // One grouped pass over the month — day × lane × status. The planner's own
    // boards window on job_date, so the calendar does too.
    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('from', sql.VarChar(10), monthStart(month))
      .input('to', sql.VarChar(10), monthEnd(month))
      .query(`
        SELECT CONVERT(varchar(10), job_date, 23) AS job_date,
               time_slot,
               status,
               COUNT(*) AS cnt
        FROM fc_detailing_jobs
        WHERE job_date >= @from AND job_date <= @to
        GROUP BY CONVERT(varchar(10), job_date, 23), time_slot, status
      `);

    const byDate = new Map<string, DayAccumulator>();
    for (const row of result.recordset ?? []) {
      const date = String(row.job_date ?? '').slice(0, 10);
      if (!date) continue;
      const slot = laneOf(row.time_slot);
      const status = String(row.status ?? '').trim().toUpperCase();
      const count = Number(row.cnt ?? 0);
      if (!Number.isFinite(count) || count <= 0) continue;

      let acc = byDate.get(date);
      if (!acc) {
        acc = { total: 0, bySlot: {}, statuses: { completed: 0, outstanding: 0, cancelled: 0, open: 0 } };
        byDate.set(date, acc);
      }

      if (!countsTowardBoard(status)) {
        acc.statuses.cancelled += count;
        continue;
      }
      acc.total += count;
      acc.bySlot[slot] = (acc.bySlot[slot] ?? 0) + count;
      if (status === 'COMPLETED') acc.statuses.completed += count;
      else acc.statuses.outstanding += count;
      if (countsAsOpen(status, slot)) acc.statuses.open += count;
    }

    const days: CalendarDay[] = [...byDate.entries()]
      .map(([date, acc]) => ({ date, ...acc }))
      .sort((a, b) => a.date.localeCompare(b.date));

    return NextResponse.json({
      success: true,
      data: { month, days, capacities: await getEffectiveSlotLimits() },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
