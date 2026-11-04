/**
 * Seed: Access Control v2 rows for the Pre-Open QC module `pre-open`
 * (spec 2026-11-02 §9), built from src/lib/preopen/permissions.ts —
 *   view                    cce, admin_team, traffic_controller, manager, qc_lead
 *   preopen:manage-actions  cce, admin_team
 *   preopen:waive-action    cce, manager
 *   preopen:workshop        cce, admin_team
 *   preopen:qc-sign         qc_lead            (sensitive)
 *   preopen:override        manager            (sensitive)
 * The module is new, so deny-by-default hides it from everyone but
 * super_admin until these rows exist. Sensitive actions are denied under
 * Access Control v2 unless a row grants them. A NON-sensitive action with no
 * row is allowed to any role that can view the module, so every view role an
 * action does not grant gets an explicit can_edit = 0 row (PREOPEN_SEED_ROWS).
 * super_admin bypasses every check and gets no row.
 *
 * Dry run by default (reads only, writes nothing).
 *   --apply            MERGE upsert each grant row to can_edit = 1
 *   --apply --no-flip  insert missing grant rows only; an existing row (e.g.
 *                      an admin's explicit deny) is never flipped
 * Deny rows are always insert-only: an existing row (e.g. an admin's
 * explicit grant) is never flipped to deny, with or without --no-flip.
 *
 * The spec seeds with --no-flip. Needs explicit sign-off per environment
 * (AGENTS.md → Migrations).
 *
 * Run: npx tsx scripts/seed-preopen-qc-permissions.ts [--apply [--no-flip]]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool, sql } from '../src/lib/db';
import { PREOPEN_SEED_ROWS, type PreopenSeedRow } from '../src/lib/preopen/permissions';

const MODULE = 'pre-open';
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

async function upsertGrant(pool: Pool, role: string, field: string): Promise<number> {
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

/** Insert-only: an existing row (grant or deny) is never touched. */
async function insertDeny(pool: Pool, role: string, field: string): Promise<number> {
  const result = await pool.request()
    .input('role', sql.VarChar(30), role)
    .input('module', sql.VarChar(50), MODULE)
    .input('field', sql.VarChar(100), field)
    .query(`
      INSERT INTO fc_field_permissions (role, module, field_name, can_edit)
      SELECT @role, @module, @field, 0
      WHERE NOT EXISTS (
        SELECT 1 FROM fc_field_permissions
        WHERE role = @role AND module = @module AND field_name = @field
      );
    `);
  return result.rowsAffected[0] ?? 0;
}

function stateOf(existing: boolean | null): string {
  if (existing === null) return 'missing';
  return existing ? 'granted' : 'DENIED';
}

async function seedGrant(pool: Pool, key: string, role: string, field: string, existing: boolean | null): Promise<void> {
  if (!APPLY) {
    const plan = existing === true ? 'no change' : existing === false && NO_FLIP ? 'kept (--no-flip)' : 'would grant';
    console.log(`[dry-run] ${key}: ${stateOf(existing)} → ${plan}`);
    return;
  }
  if (existing === false && NO_FLIP) {
    console.log(`kept explicit deny ${key} (--no-flip)`);
    return;
  }
  console.log(`${key}: ${stateOf(existing)} → upserted (${await upsertGrant(pool, role, field)} row)`);
}

async function seedDeny(pool: Pool, key: string, role: string, field: string, existing: boolean | null): Promise<void> {
  if (existing !== null) {
    console.log(`${APPLY ? '' : '[dry-run] '}${key}: ${stateOf(existing)} → kept (deny rows are insert-only)`);
    return;
  }
  if (!APPLY) {
    console.log(`[dry-run] ${key}: missing → would deny`);
    return;
  }
  console.log(`${key}: missing → denied (${await insertDeny(pool, role, field)} row)`);
}

async function seedOne(pool: Pool, row: PreopenSeedRow): Promise<void> {
  const key = `${row.role}::${MODULE}::${row.field}`;
  const existing = await currentRow(pool, row.role, row.field);
  if (row.canEdit) {
    await seedGrant(pool, key, row.role, row.field, existing);
  } else {
    await seedDeny(pool, key, row.role, row.field, existing);
  }
}

async function main() {
  if (!NO_FLIP) {
    console.log('Note: the spec seeds with --no-flip (npx tsx scripts/seed-preopen-qc-permissions.ts --apply --no-flip).');
  }
  const pool = await getPool();
  for (const row of PREOPEN_SEED_ROWS) {
    await seedOne(pool, row);
  }
  console.log(APPLY
    ? 'Done. Permission cache refreshes within 60s; restart not required.'
    : 'Dry run only — re-run with --apply --no-flip to write. Permission cache refreshes within 60s; restart not required.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
