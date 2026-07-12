/**
 * Idempotent migration: create fc_replacement_events — first-class replacement
 * chain history (root contract vehicle → covering vehicle hops) — and backfill
 * it from fc_audit_log replacement_for entries plus currently-assigned pool
 * rows that predate the audit trail.
 *
 *   root_vehicle      the customer's contract vehicle (constant across a chain)
 *   covering_vehicle  the pool/availability vehicle covering it
 *   replaced_vehicle  the previous cover this hop took over from (NULL = first hop)
 *   released_at NULL  = currently active cover
 *
 * Run: npx tsx scripts/add-replacement-events-table.ts
 * Safe to re-run: table + indexes guarded with IF NOT EXISTS; backfill only
 * runs when the table is empty.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_replacement_events')
    BEGIN
      CREATE TABLE fc_replacement_events (
        id INT IDENTITY(1,1) PRIMARY KEY,
        root_vehicle NVARCHAR(20) NOT NULL,
        covering_vehicle NVARCHAR(20) NOT NULL,
        replaced_vehicle NVARCHAR(20) NULL,
        reason NVARCHAR(200) NULL,
        source NVARCHAR(20) NOT NULL CONSTRAINT DF_fc_repl_events_source DEFAULT 'POOL',
        breakdown_case_id NVARCHAR(100) NULL,
        assigned_at DATETIME2 NOT NULL CONSTRAINT DF_fc_repl_events_assigned DEFAULT SYSUTCDATETIME(),
        assigned_by NVARCHAR(200) NULL,
        released_at DATETIME2 NULL,
        released_by NVARCHAR(200) NULL,
        released_status NVARCHAR(50) NULL
      );
      CREATE INDEX IX_fc_repl_events_root ON fc_replacement_events (root_vehicle, released_at);
      CREATE INDEX IX_fc_repl_events_cover ON fc_replacement_events (covering_vehicle, released_at);
    END
  `);
  console.log('fc_replacement_events table ready.');

  const countRes = await pool.request().query('SELECT COUNT(*) AS n FROM fc_replacement_events');
  if (countRes.recordset[0].n > 0) {
    console.log(`Backfill skipped — table already has ${countRes.recordset[0].n} rows.`);
    process.exit(0);
  }

  // Backfill 1: audit-log replacement_for assignments. released_at = the next
  // replacement_for audit entry on the same pool row (matches the derivation
  // the history endpoint used).
  const audit = await pool.request().query(`
    SELECT
      al.record_id,
      rp.vehicle AS covering_vehicle,
      al.new_value AS root_vehicle,
      al.created_at AS assigned_at,
      al.user_name AS assigned_by,
      (
        SELECT TOP 1 al2.created_at FROM fc_audit_log al2
        WHERE al2.record_table = 'fc_replacement_pool'
          AND al2.field_name = 'replacement_for'
          AND al2.record_id = al.record_id
          AND al2.created_at > al.created_at
        ORDER BY al2.created_at ASC
      ) AS released_at
    FROM fc_audit_log al
    INNER JOIN fc_replacement_pool rp ON rp.id = al.record_id
    WHERE al.record_table = 'fc_replacement_pool'
      AND al.field_name = 'replacement_for'
      AND al.new_value IS NOT NULL AND al.new_value <> ''
    ORDER BY al.created_at ASC
  `);

  let inserted = 0;
  for (const r of audit.recordset as Array<{
    covering_vehicle: string | null;
    root_vehicle: string;
    assigned_at: Date;
    assigned_by: string | null;
    released_at: Date | null;
  }>) {
    if (!r.covering_vehicle) continue;
    await pool.request()
      .input('root', sql.NVarChar(20), String(r.root_vehicle).toUpperCase().slice(0, 20))
      .input('cover', sql.NVarChar(20), String(r.covering_vehicle).toUpperCase().slice(0, 20))
      .input('at', sql.DateTime2, r.assigned_at)
      .input('by', sql.NVarChar(200), r.assigned_by)
      .input('rel', sql.DateTime2, r.released_at)
      .query(`
        INSERT INTO fc_replacement_events
          (root_vehicle, covering_vehicle, reason, source, assigned_at, assigned_by, released_at)
        VALUES (@root, @cover, NULL, 'POOL', @at, @by, @rel)
      `);
    inserted++;
  }
  console.log(`Backfilled ${inserted} events from fc_audit_log.`);

  // Backfill 2: currently-assigned pool rows with no audit trail (legacy).
  const legacy = await pool.request().query(`
    SELECT rp.vehicle, rp.replacement_for, rp.date_out
    FROM fc_replacement_pool rp
    WHERE rp.replacement_for IS NOT NULL AND rp.replacement_for <> ''
      AND NOT EXISTS (
        SELECT 1 FROM fc_replacement_events e
        WHERE e.covering_vehicle = rp.vehicle
          AND e.root_vehicle = rp.replacement_for
          AND e.released_at IS NULL
      )
  `);
  let legacyN = 0;
  for (const r of legacy.recordset as Array<{ vehicle: string; replacement_for: string; date_out: Date | null }>) {
    await pool.request()
      .input('root', sql.NVarChar(20), String(r.replacement_for).toUpperCase().slice(0, 20))
      .input('cover', sql.NVarChar(20), String(r.vehicle).toUpperCase().slice(0, 20))
      .input('at', sql.DateTime2, r.date_out ?? new Date())
      .query(`
        INSERT INTO fc_replacement_events
          (root_vehicle, covering_vehicle, reason, source, assigned_at, assigned_by)
        VALUES (@root, @cover, NULL, 'POOL', @at, NULL)
      `);
    legacyN++;
  }
  console.log(`Backfilled ${legacyN} legacy active covers. Done.`);
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
