/**
 * Idempotent migration: fc_fleet_listing last-servicing provenance — who set
 * the Last Servicing figures and from where. The sheet upload leaves these
 * NULL (or 'SHEET'); a CCE correction from the Fleet row stamps 'MANUAL' with
 * the editor, the time and the mandatory reason, and the next sheet upload
 * keeps a MANUAL value unless the sheet carries a newer servicing date.
 *
 * Run: npx tsx scripts/add-last-servicing-provenance.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

const COLUMNS: Array<[name: string, ddl: string]> = [
  ['last_servicing_source', 'VARCHAR(10) NULL'],
  ['last_servicing_edited_at', 'DATETIME NULL'],
  ['last_servicing_edited_by', 'NVARCHAR(255) NULL'],
  ['last_servicing_edit_reason', 'NVARCHAR(500) NULL'],
];

async function main() {
  const pool = await getPool();
  for (const [name, ddl] of COLUMNS) {
    await pool.request().query(`
      IF COL_LENGTH('fc_fleet_listing', '${name}') IS NULL
        ALTER TABLE fc_fleet_listing ADD ${name} ${ddl};
    `);
    console.log(`[migrate] fc_fleet_listing.${name} ensured`);
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
