import type { ConnectionPool } from 'mssql';
import { getPool, sql } from '@/lib/db';
import { todaySg, addDaysIso } from '@/lib/sgTime';
import { appendSlotOrderSql } from './slotOrder';
import { laneRankMoveSet } from './laneOrder';

/**
 * Nightly carry-forward: jobs still untouched at end of day roll to the next
 * working day (same slot), leaving a move-trail row so the original day shows
 * a ghost and the Job Journey timeline stays complete.
 *
 * "Untouched" = timed slot job (0930/1130/1330), status PENDING (or NULL),
 * nobody attended it, and it was not already rescheduled today by a person
 * (a MANUAL/PROMOTE move created today exempts the job for that night).
 */

const TIMED_SLOTS = ['0930', '1130', '1330'];

/** End of the target day's slot (same slot, new date). */
const CARRIED_SLOT_ORDER = appendSlotOrderSql('@to', 'fc_detailing_jobs.time_slot');
/** End of the Wait List on the job's own date. */
const WAITLISTED_SLOT_ORDER = appendSlotOrderSql('fc_detailing_jobs.job_date', "'WAITLIST'");

/** True when any workshop_scopes pair carries a non-empty CCR name. */
export function hasAssignedCcr(workshopScopesJson: string | null | undefined): boolean {
  if (!workshopScopesJson) return false;
  try {
    const parsed: unknown = JSON.parse(workshopScopesJson);
    if (!Array.isArray(parsed)) return false;
    return parsed.some(
      (p) => typeof p === 'object' && p !== null
        && typeof (p as { ccr?: unknown }).ccr === 'string'
        && ((p as { ccr: string }).ccr).trim() !== '',
    );
  } catch {
    return false;
  }
}

/** Today's date in SGT as YYYY-MM-DD. */
export const sgtToday = todaySg;

const addDays = addDaysIso;

function isSunday(iso: string): boolean {
  return new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;
}

/** Next working day after `fromIso` — skips Sundays and fc_public_holidays. */
export async function nextWorkingDay(pool: ConnectionPool, fromIso: string): Promise<string> {
  const holidays = await pool.request().query(
    "SELECT CONVERT(varchar(10), holiday_date, 23) AS d FROM fc_public_holidays WHERE holiday_date > GETDATE() - 1",
  );
  const holidaySet = new Set((holidays.recordset as Array<{ d: string }>).map((r) => r.d));

  let candidate = addDays(fromIso, 1);
  for (let i = 0; i < 14; i++) {
    if (!isSunday(candidate) && !holidaySet.has(candidate)) return candidate;
    candidate = addDays(candidate, 1);
  }
  return candidate; // safety valve — never loops forever
}

export interface CarryForwardResult {
  scanned: number;
  carried: number;
  /** Jobs without any assigned CCR — parked on the Wait List instead of rolling. */
  waitlisted: number;
  toDate: string | null;
  errors: string[];
}

export async function runCarryForwardSweep(now: Date = new Date()): Promise<CarryForwardResult> {
  const pool = await getPool();
  const today = sgtToday(now);
  const errors: string[] = [];

  // Target day + candidate scan are independent — run them together.
  const [target, candidates] = await Promise.all([
    nextWorkingDay(pool, today),
    // Untouched = PENDING/NULL status, nobody attended, in a timed slot today,
    // and not manually rescheduled today (human move exempts one night).
    pool.request()
    .input('today', sql.Date, today)
    .query(`
      SELECT j.id, j.time_slot, j.workshop_scopes
      FROM fc_detailing_jobs j
      WHERE j.job_date = @today
        AND j.time_slot IN ('${TIMED_SLOTS.join("','")}')
        AND (j.status IS NULL OR j.status = 'PENDING')
        AND j.attended_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM fc_detailing_job_moves m
          WHERE m.job_id = j.id
            AND m.reason IN ('MANUAL', 'PROMOTE')
            AND CAST(m.created_at AS DATE) = CAST(GETDATE() AS DATE)
        )
      -- Board order, so carried jobs keep their relative run order when
      -- they are appended to the next day's slot.
      ORDER BY j.time_slot, j.slot_order, j.created_at, j.id
    `),
  ]);

  let carried = 0;
  let waitlisted = 0;
  // Parked jobs land at the bottom of the Wait List's unranked block.
  const waitlistRankSet = await laneRankMoveSet({ slot: "'WAITLIST'" });
  for (const row of candidates.recordset as Array<{ id: string; time_slot: string; workshop_scopes: string | null }>) {
    try {
      if (hasAssignedCcr(row.workshop_scopes)) {
        // CCR already on the job — keep its slot, roll to the next working day.
        await pool.request()
          .input('id', sql.NVarChar(100), row.id)
          .input('to', sql.Date, target)
          // Appended after the jobs already booked on that day's slot — the
          // old position would collide with theirs.
          .query(`
            UPDATE fc_detailing_jobs
            SET job_date = @to, slot_order = ${CARRIED_SLOT_ORDER}, updated_at = GETDATE()
            WHERE id = @id
          `);
        await pool.request()
          .input('id', sql.NVarChar(100), row.id)
          .input('from', sql.Date, today)
          .input('slot', sql.NVarChar(20), row.time_slot)
          .input('to', sql.Date, target)
          .query(`
            INSERT INTO fc_detailing_job_moves (job_id, from_date, from_slot, to_date, to_slot, reason, moved_by)
            VALUES (@id, @from, @slot, @to, @slot, 'CARRY_FORWARD', 'system')
          `);
        carried++;
      } else {
        // No CCR assigned — park on the Wait List instead of rolling the slot.
        // job_date stays put so the waitlist aging badge counts from today.
        await pool.request()
          .input('id', sql.NVarChar(100), row.id)
          .query(`
            UPDATE fc_detailing_jobs
            SET time_slot = 'WAITLIST', slot_order = ${WAITLISTED_SLOT_ORDER}${waitlistRankSet}, updated_at = GETDATE()
            WHERE id = @id
          `);
        await pool.request()
          .input('id', sql.NVarChar(100), row.id)
          .input('from', sql.Date, today)
          .input('slot', sql.NVarChar(20), row.time_slot)
          .query(`
            INSERT INTO fc_detailing_job_moves (job_id, from_date, from_slot, to_date, to_slot, reason, moved_by)
            VALUES (@id, @from, @slot, @from, 'WAITLIST', 'CARRY_FORWARD', 'system')
          `);
        waitlisted++;
      }
    } catch (err) {
      errors.push(`${row.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { scanned: candidates.recordset.length, carried, waitlisted, toDate: carried > 0 ? target : null, errors };
}

/** Record a human reschedule (manual date/slot edit or Wait List promote). Never throws. */
export async function recordJobMove(
  pool: ConnectionPool,
  p: { jobId: string; fromDate: string; fromSlot: string | null; toDate: string; toSlot: string | null; reason: 'MANUAL' | 'PROMOTE' | 'REPL_REJECTED' | 'REOPENED'; movedBy: string | null },
): Promise<void> {
  try {
    await pool.request()
      .input('id', sql.NVarChar(100), p.jobId)
      .input('from', sql.Date, p.fromDate)
      .input('fslot', sql.NVarChar(20), p.fromSlot)
      .input('to', sql.Date, p.toDate)
      .input('tslot', sql.NVarChar(20), p.toSlot)
      .input('reason', sql.NVarChar(20), p.reason)
      .input('by', sql.NVarChar(200), p.movedBy)
      .query(`
        INSERT INTO fc_detailing_job_moves (job_id, from_date, from_slot, to_date, to_slot, reason, moved_by)
        VALUES (@id, @from, @fslot, @to, @tslot, @reason, @by)
      `);
  } catch (err) {
    console.error('[job moves] record failed:', err);
  }
}
