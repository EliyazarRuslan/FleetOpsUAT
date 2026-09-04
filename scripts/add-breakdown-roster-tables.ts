/**
 * Idempotent migration: Breakdown Roster module tables + rate-card seed.
 *
 *   fc_breakdown_roster_days        one row per calendar date: Main / Standby 2 / Standby 3
 *   fc_breakdown_roster_rates       duty allowance by slot × day type, effective-dated,
 *                                   optional per-person override
 *   fc_breakdown_roster_adjustments signed per-person per-month corrections with a reason
 *
 * Seeds the general rate card from the "Breakdown Rooster 2026" workbook:
 *   Feb 2025            1st 40/60/100  2nd 20/30/50  3rd 0
 *   Mar 2025 → onwards  1st 30/40/100  2nd 20/30/50  3rd 0
 * Per-person overrides are seeded only when the ids are passed, otherwise the
 * admin adds them in the Rates tab:
 *   --ken=<mobile_users.id>  Ken's "3rd – KEN" $20 weekday (Feb 2025 → Jan 2026),
 *                            Ken's Jan 2026 1st $35 / 2nd $25
 *   --ali=<mobile_users.id>  Ali's Standby 3 $20 weekday from May 2026 (OJT allowance)
 * Standby 3 is otherwise unpaid — the workbook only ever priced it for trainees.
 *
 * Money is DECIMAL(12,2) SGD. Run: npx tsx scripts/add-breakdown-roster-tables.ts [--ken=<id>] [--ali=<id>]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool, sql } from '../src/lib/db';

const kenArg = process.argv.find((a) => a.startsWith('--ken='))?.slice(6) ?? null;
const aliArg = process.argv.find((a) => a.startsWith('--ali='))?.slice(6) ?? null;

type Seed = { slot: 1 | 2 | 3; dayType: 'WEEKDAY' | 'SAT' | 'SUNPH'; amount: number; from: string; to: string | null; userId?: string | null; note?: string };
const GENERAL: Seed[] = [
  { slot: 1, dayType: 'WEEKDAY', amount: 40, from: '2025-02-01', to: '2025-02-28', note: 'Feb 2025 card' },
  { slot: 1, dayType: 'SAT', amount: 60, from: '2025-02-01', to: '2025-02-28', note: 'Feb 2025 card' },
  { slot: 1, dayType: 'SUNPH', amount: 100, from: '2025-02-01', to: '2025-02-28', note: 'Feb 2025 card' },
  { slot: 2, dayType: 'WEEKDAY', amount: 20, from: '2025-02-01', to: null },
  { slot: 2, dayType: 'SAT', amount: 30, from: '2025-02-01', to: null },
  { slot: 2, dayType: 'SUNPH', amount: 50, from: '2025-02-01', to: null },
  { slot: 3, dayType: 'WEEKDAY', amount: 0, from: '2025-02-01', to: null, note: 'Standby 3 unpaid (business rule, editable)' },
  { slot: 3, dayType: 'SAT', amount: 0, from: '2025-02-01', to: null },
  { slot: 3, dayType: 'SUNPH', amount: 0, from: '2025-02-01', to: null },
  { slot: 1, dayType: 'WEEKDAY', amount: 30, from: '2025-03-01', to: null, note: 'Mar 2025 card' },
  { slot: 1, dayType: 'SAT', amount: 40, from: '2025-03-01', to: null, note: 'Mar 2025 card' },
  { slot: 1, dayType: 'SUNPH', amount: 100, from: '2025-03-01', to: null, note: 'Mar 2025 card' },
];
const aliOverrides = (id: string): Seed[] => [
  { slot: 3, dayType: 'WEEKDAY', amount: 20, from: '2026-05-01', to: null, userId: id, note: 'Standby 3 OJT allowance – Ali' },
];
const kenOverrides = (id: string): Seed[] => [
  { slot: 3, dayType: 'WEEKDAY', amount: 20, from: '2025-02-01', to: '2026-01-31', userId: id, note: '3rd – KEN allowance' },
  { slot: 1, dayType: 'WEEKDAY', amount: 35, from: '2026-01-01', to: '2026-01-31', userId: id, note: 'Jan 26 1st – Ken' },
  { slot: 2, dayType: 'WEEKDAY', amount: 25, from: '2026-01-01', to: '2026-01-31', userId: id, note: 'Jan 26 2nd – Ken' },
];

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF OBJECT_ID('fc_breakdown_roster_days', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_breakdown_roster_days (
        roster_date DATE NOT NULL PRIMARY KEY,
        main_user_id NVARCHAR(100) NULL,
        standby2_user_id NVARCHAR(100) NULL,
        standby3_user_id NVARCHAR(100) NULL,
        remarks NVARCHAR(500) NULL,
        source VARCHAR(10) NOT NULL DEFAULT 'PLAN',
        updated_by_user_id INT NULL,
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
      PRINT 'fc_breakdown_roster_days created';
    END
  `);
  await pool.request().query(`
    IF OBJECT_ID('fc_breakdown_roster_rates', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_breakdown_roster_rates (
        id INT IDENTITY(1,1) PRIMARY KEY,
        slot TINYINT NOT NULL,
        day_type VARCHAR(8) NOT NULL,
        amount DECIMAL(12,2) NOT NULL,
        effective_from DATE NOT NULL,
        effective_to DATE NULL,
        user_id NVARCHAR(100) NULL,
        note NVARCHAR(200) NULL,
        updated_by_user_id INT NULL,
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT CK_fc_bdr_rate_slot CHECK (slot IN (1, 2, 3)),
        CONSTRAINT CK_fc_bdr_rate_day CHECK (day_type IN ('WEEKDAY', 'SAT', 'SUNPH'))
      );
      CREATE INDEX IX_fc_bdr_rates_lookup ON fc_breakdown_roster_rates (slot, day_type, effective_from);
      PRINT 'fc_breakdown_roster_rates created';
    END
  `);
  await pool.request().query(`
    IF OBJECT_ID('fc_breakdown_roster_adjustments', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_breakdown_roster_adjustments (
        id INT IDENTITY(1,1) PRIMARY KEY,
        period_month CHAR(7) NOT NULL,
        user_id NVARCHAR(100) NOT NULL,
        amount DECIMAL(12,2) NOT NULL,
        reason NVARCHAR(300) NOT NULL,
        created_by_user_id INT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
      CREATE INDEX IX_fc_bdr_adj_month ON fc_breakdown_roster_adjustments (period_month, user_id);
      PRINT 'fc_breakdown_roster_adjustments created';
    END
  `);

  const seeds = [...GENERAL, ...(kenArg ? kenOverrides(kenArg) : []), ...(aliArg ? aliOverrides(aliArg) : [])];
  let inserted = 0;
  for (const s of seeds) {
    const r = await pool
      .request()
      .input('slot', sql.TinyInt, s.slot)
      .input('day', sql.VarChar(8), s.dayType)
      .input('amount', sql.Decimal(12, 2), s.amount)
      .input('from', sql.Date, s.from)
      .input('to', sql.Date, s.to)
      .input('uid', sql.NVarChar(100), s.userId ?? null)
      .input('note', sql.NVarChar(200), s.note ?? null)
      .query(`
        IF NOT EXISTS (
          SELECT 1 FROM fc_breakdown_roster_rates
          WHERE slot = @slot AND day_type = @day AND effective_from = @from
            AND ((user_id IS NULL AND @uid IS NULL) OR user_id = @uid)
        )
        INSERT INTO fc_breakdown_roster_rates (slot, day_type, amount, effective_from, effective_to, user_id, note)
        VALUES (@slot, @day, @amount, @from, @to, @uid, @note)
      `);
    inserted += r.rowsAffected[0] ?? 0;
  }
  console.log(`[migrate] breakdown roster tables ensured; ${inserted} rate row(s) seeded`);
  if (!kenArg) console.log('[migrate] Ken overrides not seeded — re-run with --ken=<mobile_users.id> or add them in the Rates tab.');
  if (!aliArg) console.log('[migrate] Ali override not seeded — re-run with --ali=<mobile_users.id> or add it in the Rates tab.');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[migrate] failed:', err);
    process.exit(1);
  });
