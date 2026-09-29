/**
 * Seed: grant CCE the field permissions needed to promote a Wait List job
 * to a time slot in Command Center. Promote is a PATCH /api/detailing with
 * { timeSlot, jobDate }, both gated by fc_field_permissions (deny-by-default),
 * so CCE needs can_edit=1 rows for detailing::timeSlot and detailing::jobDate.
 * The action row __action__:promote-past-cutoff lets CCE promote onto a
 * same-day slot whose cutoff has passed (reason required, audited).
 *
 * Idempotent — MERGE upserts each (role, module, field) row.
 *
 * Run: npx tsx scripts/seed-cce-promote-permissions.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';

const GRANTS: { role: string; module: string; field: string }[] = [
  { role: 'cce', module: 'detailing', field: 'timeSlot' },
  { role: 'cce', module: 'detailing', field: 'jobDate' },
  { role: 'cce', module: 'detailing', field: '__action__:promote-past-cutoff' },
];

async function main() {
  const pool = await getPool();

  for (const g of GRANTS) {
    const result = await pool.request()
      .input('role', sql.VarChar(30), g.role)
      .input('module', sql.VarChar(50), g.module)
      .input('field', sql.VarChar(100), g.field)
      .query(`
        MERGE fc_field_permissions AS t
        USING (SELECT @role AS role, @module AS module, @field AS field_name) AS s
        ON t.role = s.role AND t.module = s.module AND t.field_name = s.field_name
        WHEN MATCHED THEN UPDATE SET can_edit = 1
        WHEN NOT MATCHED THEN INSERT (role, module, field_name, can_edit) VALUES (@role, @module, @field, 1);
      `);
    console.log(`upserted ${g.role}::${g.module}::${g.field} (${result.rowsAffected[0]} row)`);
  }

  console.log('Done. Permission cache refreshes within 60s; restart not required.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
