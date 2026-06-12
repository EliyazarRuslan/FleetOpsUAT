/**
 * One-off migration: fc_location_pings — unified location stream for the
 * fleet map. Sources: PHONE (CCR/SRT browser GPS while on a job) and
 * GEOCODED (typed FleetOps location fields resolved via OneMap). Idempotent.
 *
 * Run: npx tsx scripts/migrate-location-pings.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  const exists = await pool.request().query(
    `SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'fc_location_pings'`,
  );
  if (exists.recordset.length === 0) {
    await pool.request().query(`
      CREATE TABLE fc_location_pings (
        id NVARCHAR(100) PRIMARY KEY,
        source NVARCHAR(20) NOT NULL,
        mobile_user_id NVARCHAR(100) NULL,
        user_name NVARCHAR(255) NULL,
        vehicle NVARCHAR(50) NULL,
        job_id NVARCHAR(100) NULL,
        lat FLOAT NOT NULL,
        lon FLOAT NOT NULL,
        accuracy FLOAT NULL,
        raw_text NVARCHAR(500) NULL,
        created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      );
      CREATE INDEX IX_fc_location_pings_created ON fc_location_pings(created_at DESC);
      CREATE INDEX IX_fc_location_pings_user ON fc_location_pings(mobile_user_id, created_at DESC);
    `);
    console.log('✓ created fc_location_pings + indexes');
  } else {
    console.log('• fc_location_pings already exists — skip');
  }
  console.log('done.');
  process.exit(0);
}

main().catch((e) => { console.error('migration failed:', e); process.exit(1); });
