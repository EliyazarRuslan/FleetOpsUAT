/**
 * One-off seed: insert nav_access rows for mobile-only roles (ccr, srt)
 * with has_access = 0 for all dashboard modules.
 * Idempotent — skips rows that already exist.
 *
 * Run: npx tsx scripts/seed-mobile-only-roles.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';
import { MOBILE_ONLY_ROLES, MODULES } from '../src/app/(dashboard)/settings/_lib/types';

async function main() {
  const pool = await getPool();
  let inserted = 0;
  let skipped = 0;

  for (const role of MOBILE_ONLY_ROLES) {
    for (const nav_href of MODULES) {
      // Check whether a row already exists for this (role, nav_href) pair.
      const existing = await pool
        .request()
        .input('role', role)
        .input('nav_href', nav_href)
        .query(
          `SELECT 1 FROM nav_access WHERE role = @role AND nav_href = @nav_href`,
        );

      if (existing.recordset.length > 0) {
        console.log(`  skip  ${role}  ${nav_href}  (already exists)`);
        skipped++;
        continue;
      }

      await pool
        .request()
        .input('role', role)
        .input('nav_href', nav_href)
        .query(
          `INSERT INTO nav_access (role, nav_href, has_access) VALUES (@role, @nav_href, 0)`,
        );

      console.log(`  ✓ inserted  ${role}  ${nav_href}  has_access=0`);
      inserted++;
    }
  }

  console.log(`\ndone — inserted ${inserted}, skipped ${skipped}.`);
  process.exit(0);
}

main().catch((e) => {
  console.error('seed failed:', e);
  process.exit(1);
});
