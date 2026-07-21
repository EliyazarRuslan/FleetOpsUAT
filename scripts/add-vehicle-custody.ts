/**
 * fc_vehicle_custody — who physically drove a vehicle, when.
 *
 * One row per hand-carry leg: opened when a CCR taps "Drive Out" on the
 * mobile job (out_at), closed when they tap "Returned HQ" (in_at). Answers
 * "who was driving SMU2422M at 14:32 on the 21st?" for summons/fines.
 *
 * Idempotent — safe to re-run. Run: npx tsx scripts/add-vehicle-custody.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF OBJECT_ID(N'fc_vehicle_custody', N'U') IS NULL
    BEGIN
      CREATE TABLE fc_vehicle_custody (
        id INT IDENTITY(1,1) PRIMARY KEY,
        vehicle_no NVARCHAR(20) NOT NULL,
        driver_name NVARCHAR(255) NOT NULL,
        mobile_user_id NVARCHAR(100) NULL,
        job_id VARCHAR(100) NULL,
        purpose NVARCHAR(30) NOT NULL DEFAULT 'REPLACEMENT_DELIVERY',
        out_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        in_at DATETIME2 NULL,
        notes NVARCHAR(500) NULL,
        created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      );
      CREATE INDEX IX_fc_vehicle_custody_vehicle ON fc_vehicle_custody (vehicle_no, out_at DESC);
      CREATE INDEX IX_fc_vehicle_custody_job ON fc_vehicle_custody (job_id);
    END
  `);

  console.log('fc_vehicle_custody ready.');
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
