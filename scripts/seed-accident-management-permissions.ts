/**
 * Seed: grant the accident management catalog actions (spec 2026-10-23 §9)
 * from src/lib/accidents/permissions.ts —
 *   reveal-nric   → cce, manager            (sensitive)
 *   override-hold → manager                  (sensitive)
 *   report-create → cce, admin_team, ccr, srt (mobile CCR/SRT create + sign)
 *   report-void, set-status, edit-costs, edit-case → cce, admin_team (sensitive)
 *   email-report  → cce, admin_team
 *   export        → cce, admin_team, manager
 * Sensitive actions are denied under Access Control v2 unless a row grants
 * them, so on a v2 database these grants are what enables the office path.
 * super_admin bypasses every check and gets no row. Module VIEW is not
 * granted here.
 *
 * Dry run by default (reads only, writes nothing).
 *   --apply            MERGE upsert each (role, module, field) row to can_edit = 1
 *   --apply --no-flip  insert missing rows only; an existing row (e.g. an
 *                      admin's explicit deny) is never flipped
 *
 * Run: npx tsx scripts/seed-accident-management-permissions.ts [--apply [--no-flip]]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool, sql } from '../src/lib/db';
import { actionFieldName } from '../src/lib/accessCatalog/types';
import { ACCIDENT_MANAGEMENT_GRANTS } from '../src/lib/accidents/permissions';

const MODULE = 'accidents';
const APPLY = process.argv.includes('--apply');
const NO_FLIP = process.argv.includes('--no-flip');

type Pool = Awaited<ReturnType<typeof getPool>>;

async function currentRow(pool: Pool, role: string, field: string): Promise<boolean | null> {
  const r = await pool.request()
    .input('role', sql.VarChar(30), role)
    .input('module', sql.VarChar(50), MODULE)
    .input('field', sql.VarChar(100), field)
    .query<{ can_edit: boolean | number }>(
      'SELECT can_edit FROM fc_field_permissions WHERE role = @role AND module = @module AND field_name = @field',
    );
  const row = r.recordset[0];
  return row ? Boolean(row.can_edit) : null;
}

async function upsert(pool: Pool, role: string, field: string): Promise<number> {
  const result = await pool.request()
    .input('role', sql.VarChar(30), role)
    .input('module', sql.VarChar(50), MODULE)
    .input('field', sql.VarChar(100), field)
    .query(`
      MERGE fc_field_permissions AS t
      USING (SELECT @role AS role, @module AS module, @field AS field_name) AS s
      ON t.role = s.role AND t.module = s.module AND t.field_name = s.field_name
      ${NO_FLIP ? '' : 'WHEN MATCHED THEN UPDATE SET can_edit = 1'}
      WHEN NOT MATCHED THEN INSERT (role, module, field_name, can_edit) VALUES (@role, @module, @field, 1);
    `);
  return result.rowsAffected[0] ?? 0;
}

async function main() {
  const pool = await getPool();
  for (const { role, action } of ACCIDENT_MANAGEMENT_GRANTS) {
    const field = actionFieldName(action);
    const key = `${role}::${MODULE}::${field}`;
    const existing = await currentRow(pool, role, field);
    const state = existing === null ? 'missing' : existing ? 'granted' : 'DENIED';
    if (!APPLY) {
      const plan = existing === true ? 'no change' : existing === false && NO_FLIP ? 'kept (--no-flip)' : 'would grant';
      console.log(`[dry-run] ${key}: ${state} → ${plan}`);
      continue;
    }
    if (existing === false && NO_FLIP) {
      console.log(`kept explicit deny ${key} (--no-flip)`);
      continue;
    }
    console.log(`${key}: ${state} → upserted (${await upsert(pool, role, field)} row)`);
  }
  console.log(APPLY ? 'Done. Permission cache refreshes within 60s; restart not required.' : 'Dry run only — re-run with --apply to write.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
