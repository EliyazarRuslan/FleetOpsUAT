/**
 * Idempotent seed: add the two Recovery tier incentive types the Earnings
 * Ledger auto-fills (IncentiveViewTable → outsourceTierAmount /
 * replacementTierAmount) to the RECOVERY catalogue.
 *
 *   "Outsource Jobs Tier"      — flat $8/$4/$2 by towing-vendor reports per month
 *   "Replacement Issued Tier"  — flat $48/$42/$36/$32 by replacement_needed reports
 *
 * Each label is inserted right after "Breakdown incentives" (or at the end of
 * the RECOVERY list when that row is absent), shifting later rows down one.
 * Present (active or not) → left untouched, reported.
 *
 * Run:  npx tsx scripts/seed-incentive-type-recovery-tiers.ts
 * Safe to re-run: every step is guarded; nothing is deleted or overwritten.
 * Spec: docs/superpowers/specs/2026-09-14-recovery-tier-incentives-design.md
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import sql from 'mssql';
import { getPool } from '../src/lib/db';

const TABLE = 'fc_timesheet_incentive_types';
const CATEGORY = 'RECOVERY';
const ANCHOR = 'Breakdown incentives';
const LABELS = ['Outsource Jobs Tier', 'Replacement Issued Tier'] as const;
// Any of these already in the table anchors the insert point: the fixed anchor
// row plus every label this script owns (earlier ones are inserted first).
const PRIOR_LABELS = [ANCHOR, ...LABELS] as const;

async function main() {
  const pool = await getPool();

  const schema = await pool.request().query(`
    SELECT
      CASE WHEN OBJECT_ID('${TABLE}', 'U') IS NULL THEN 0 ELSE 1 END AS hasTable,
      CASE WHEN EXISTS (
        SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('${TABLE}') AND name = 'category'
      ) THEN 1 ELSE 0 END AS hasCategory
  `);
  const { hasTable, hasCategory } = schema.recordset[0] as { hasTable: number; hasCategory: number };
  if (!hasTable) throw new Error(`${TABLE} does not exist — run scripts/add-incentive-timesheet-tables.ts first`);
  if (!hasCategory) throw new Error(`${TABLE}.category is missing — run scripts/add-incentive-types-category.ts first`);

  for (const label of LABELS) {
    const existing = await pool
      .request()
      .input('cat', sql.NVarChar(20), CATEGORY)
      .input('label', sql.NVarChar(100), label)
      .query(`SELECT id, seq, active FROM ${TABLE} WHERE category = @cat AND label = @label`);

    if (existing.recordset.length > 0) {
      const row = existing.recordset[0] as { id: number; seq: number; active: boolean };
      console.log(
        `[seed] "${label}" already present (id ${row.id}, seq ${row.seq}${row.active ? '' : ', INACTIVE — re-enable it in Settings → Incentive types'})`,
      );
      continue;
    }

    // Insert after the anchor row (or after the last RECOVERY row).
    const anchorReq = pool.request().input('cat', sql.NVarChar(20), CATEGORY);
    PRIOR_LABELS.forEach((l, i) => anchorReq.input(`p${i}`, sql.NVarChar(100), l));
    const anchor = await anchorReq.query(`
        SELECT COALESCE(
          (SELECT MAX(seq) FROM ${TABLE} WHERE category = @cat AND label IN (${PRIOR_LABELS.map((_, i) => `@p${i}`).join(', ')})),
          (SELECT MAX(seq) FROM ${TABLE} WHERE category = @cat),
          0
        ) AS afterSeq
      `);
    const afterSeq = Number((anchor.recordset[0] as { afterSeq: number }).afterSeq);
    const newSeq = afterSeq + 1;

    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx)
        .input('cat', sql.NVarChar(20), CATEGORY)
        .input('seq', sql.Int, newSeq)
        .query(`UPDATE ${TABLE} SET seq = seq + 1, updated_at = GETDATE() WHERE category = @cat AND seq >= @seq`);
      await new sql.Request(tx)
        .input('cat', sql.NVarChar(20), CATEGORY)
        .input('label', sql.NVarChar(100), label)
        .input('seq', sql.Int, newSeq)
        .query(`INSERT INTO ${TABLE} (category, label, seq, active) VALUES (@cat, @label, @seq, 1)`);
      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    }
    console.log(`[seed] inserted "${label}" as ${CATEGORY} seq ${newSeq}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[seed] failed:', err);
    process.exit(1);
  });
