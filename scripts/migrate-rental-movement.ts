/**
 * One-off migration for the Module D rental-movement flows.
 *
 * Ensures `rental_events` has every column the check-out / check-in routes
 * write, plus a read index on (asset_id, created_at) for movement-history
 * lookups. Vehicle state is already covered by the `vehicle_statuses` table
 * (code enum incl. SHORT_TERM / REPLACEMENT_OUT), so no `vehicles` column is
 * added here.
 *
 * Idempotent — safe to run repeatedly.
 *
 * Run: npx tsx scripts/migrate-rental-movement.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

const TABLE = 'rental_events';

/** Columns the check-out / check-in routes depend on. */
const COLUMNS: Array<{ name: string; ddl: string }> = [
  { name: 'booking_id', ddl: 'booking_id NVARCHAR(100) NULL' },
  { name: 'asset_id', ddl: 'asset_id NVARCHAR(100) NULL' },
  { name: 'event_type', ddl: 'event_type NVARCHAR(32) NULL' },
  { name: 'inspection_id', ddl: 'inspection_id NVARCHAR(100) NULL' },
  { name: 'vehicle_status', ddl: 'vehicle_status NVARCHAR(50) NULL' },
  { name: 'mileage_reading', ddl: 'mileage_reading INT NULL' },
  { name: 'fuel_level', ddl: 'fuel_level NVARCHAR(20) NULL' },
  { name: 'checklist_data', ddl: 'checklist_data NVARCHAR(MAX) NULL' },
  { name: 'performed_by', ddl: 'performed_by INT NULL' },
  { name: 'customer_signature', ddl: 'customer_signature NVARCHAR(MAX) NULL' },
  { name: 'gps_latitude', ddl: 'gps_latitude FLOAT NULL' },
  { name: 'gps_longitude', ddl: 'gps_longitude FLOAT NULL' },
  { name: 'notes', ddl: 'notes NVARCHAR(1000) NULL' },
  { name: 'created_at', ddl: 'created_at DATETIME2 NOT NULL CONSTRAINT DF_rental_events_created_at DEFAULT SYSUTCDATETIME()' },
];

const INDEX_NAME = 'idx_rental_events_asset_created';

async function main() {
  const pool = await getPool();

  // 1. Confirm the table exists before touching it.
  const tableExists = await pool
    .request()
    .query(
      `SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = '${TABLE}'`,
    );
  if (tableExists.recordset.length === 0) {
    throw new Error(
      `Table ${TABLE} does not exist — create it before running this migration`,
    );
  }

  // 2. Add any missing columns.
  for (const col of COLUMNS) {
    const exists = await pool
      .request()
      .query(
        `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = '${TABLE}' AND COLUMN_NAME = '${col.name}'`,
      );
    if (exists.recordset.length === 0) {
      await pool.request().query(`ALTER TABLE ${TABLE} ADD ${col.ddl}`);
      console.log(`✓ added ${TABLE}.${col.name}`);
    } else {
      console.log(`• ${TABLE}.${col.name} already exists — skip`);
    }
  }

  // 3. Add the movement-history read index.
  const indexExists = await pool
    .request()
    .query(
      `SELECT 1 FROM sys.indexes WHERE name = '${INDEX_NAME}' AND object_id = OBJECT_ID('${TABLE}')`,
    );
  if (indexExists.recordset.length === 0) {
    await pool
      .request()
      .query(
        `CREATE INDEX ${INDEX_NAME} ON ${TABLE} (asset_id, created_at DESC)`,
      );
    console.log(`✓ created index ${INDEX_NAME}`);
  } else {
    console.log(`• index ${INDEX_NAME} already exists — skip`);
  }

  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
