import { getPool, getReadPool, sql } from '@/lib/db';
import type { RosterDay, RosterDayInput } from '@/lib/breakdownRoster/types';
import { generateRotation, mergeGenerated, monthRange } from '@/lib/breakdownRoster/rotation';

/**
 * fc_breakdown_roster_days — one row per calendar date (Main / Standby 2 /
 * Standby 3 + remarks). Dates travel as yyyy-mm-dd strings (SGT wall dates);
 * user ids are mobile_users.id.
 */

interface DayRow {
  date: string;
  main: string | null;
  standby2: string | null;
  standby3: string | null;
  remarks: string | null;
  source: string;
}

const toDay = (r: DayRow): RosterDay => ({
  date: r.date,
  main: r.main,
  standby2: r.standby2,
  standby3: r.standby3,
  remarks: r.remarks,
  source: r.source === 'IMPORT' ? 'IMPORT' : 'PLAN',
});

/** Roster rows between two inclusive dates, ascending. */
export async function listDays(from: string, to: string): Promise<RosterDay[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query<DayRow>(`
      SELECT CONVERT(varchar(10), roster_date, 23) AS date,
        main_user_id AS main, standby2_user_id AS standby2, standby3_user_id AS standby3,
        remarks, source
      FROM fc_breakdown_roster_days
      WHERE roster_date BETWEEN @from AND @to
      ORDER BY roster_date ASC
    `);
  return result.recordset.map(toDay);
}

const MERGE_DAY = `
  MERGE fc_breakdown_roster_days AS t
  USING (SELECT @date AS roster_date) AS s ON t.roster_date = s.roster_date
  WHEN MATCHED THEN UPDATE SET
    main_user_id = @main, standby2_user_id = @standby2, standby3_user_id = @standby3,
    remarks = @remarks, source = 'PLAN', updated_by_user_id = @by, updated_at = GETDATE()
  WHEN NOT MATCHED THEN INSERT
    (roster_date, main_user_id, standby2_user_id, standby3_user_id, remarks, source, updated_by_user_id)
    VALUES (@date, @main, @standby2, @standby3, @remarks, 'PLAN', @by);
`;

/** Upsert every input as a hand-planned (`source='PLAN'`) row, atomically. */
export async function upsertDays(inputs: readonly RosterDayInput[], byUserId: number): Promise<{ written: number }> {
  if (inputs.length === 0) return { written: 0 };
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const d of inputs) {
      await new sql.Request(tx)
        .input('date', sql.Date, d.date)
        .input('main', sql.NVarChar(100), d.main)
        .input('standby2', sql.NVarChar(100), d.standby2)
        .input('standby3', sql.NVarChar(100), d.standby3)
        .input('remarks', sql.NVarChar(500), d.remarks)
        .input('by', sql.Int, byUserId)
        .query(MERGE_DAY);
    }
    await tx.commit();
    return { written: inputs.length };
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
}

export interface GenerateMonthArgs {
  month: string; // yyyy-mm
  startWednesday: string; // yyyy-mm-dd, must be a Wednesday
  order: [string, string, string]; // [main, standby2, standby3] on startWednesday
  overwrite?: boolean;
  byUserId: number;
}

/** Fill a month with the Wednesday rotation; existing rows win unless `overwrite`. */
export async function generateMonth(args: GenerateMonthArgs): Promise<{ written: number }> {
  const { from, to } = monthRange(args.month);
  const generated = generateRotation({ from, to, startWednesday: args.startWednesday, order: args.order });
  const existing = await listDays(from, to);
  const toWrite = mergeGenerated(existing, generated, args.overwrite === true);
  return upsertDays(toWrite, args.byUserId);
}
