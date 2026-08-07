/**
 * Idempotent migration: add checklist_photos to fc_detailing_jobs — Vehicle
 * Checklist condition shots captured on mobile, categorized Front/Back/OBU.
 * JSON object: `{"front":[urls],"back":[urls],"obu":[urls]}`.
 *
 * The URLs are ALSO merged into photo_urls (single source for grids/counts);
 * this column only carries the categorization.
 *
 * Run: npx tsx scripts/add-detailing-checklist-photos.ts
 * Safe to re-run: guarded with IF NOT EXISTS.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.columns
      WHERE object_id = OBJECT_ID('fc_detailing_jobs') AND name = 'checklist_photos'
    )
    BEGIN
      ALTER TABLE fc_detailing_jobs ADD checklist_photos NVARCHAR(MAX) NULL;
    END
  `);
  console.log('fc_detailing_jobs.checklist_photos column ready.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
