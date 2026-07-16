/**
 * Idempotent migration: create fc_utilization_snapshots — end-of-day vehicle
 * utilization per subgroup, combining the MX (Maximo) hired-out logic with the
 * FleetOps replacement overlay. Mirrors what sp_CalcDailyUtilization does in
 * MAXDB, but reconciled per-vehicle and stored on the FleetOps side.
 *
 * One row per (snapshot_date, product, subgroup). subgroup 'ZZ_TOTAL' is the
 * fleet-wide rollup, matching the MX report convention.
 *
 * Run: npx tsx scripts/add-utilization-snapshots.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF OBJECT_ID(N'fc_utilization_snapshots', N'U') IS NULL
    BEGIN
      CREATE TABLE fc_utilization_snapshots (
        id INT IDENTITY(1,1) PRIMARY KEY,
        snapshot_date DATE NOT NULL,
        product NVARCHAR(25) NOT NULL,
        subgroup NVARCHAR(50) NOT NULL,
        total_count INT NOT NULL,
        mx_hired_count INT NOT NULL,
        fo_replacement_count INT NOT NULL,
        fo_short_term_count INT NOT NULL DEFAULT 0,
        committed_count INT NOT NULL DEFAULT 0,
        utilized_count INT NOT NULL,
        conflict_count INT NOT NULL DEFAULT 0,
        created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_fc_util_snap UNIQUE (snapshot_date, product, subgroup)
      );
      CREATE INDEX IX_fc_util_snap_date ON fc_utilization_snapshots (snapshot_date);
    END
  `);

  console.log('fc_utilization_snapshots ready.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
