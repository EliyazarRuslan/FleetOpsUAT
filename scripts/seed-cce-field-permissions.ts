/**
 * Seed: grant the CCE role edit access to every Command Center (detailing)
 * field. fc_field_permissions is deny-by-default, so without explicit
 * can_edit=1 rows a CCE user's job edits 403 with "No permission to edit".
 * Admins can revoke individual fields afterwards in
 * Settings → Read & Write Access.
 *
 * Also creates fc_field_permissions if it doesn't exist (the table has no
 * migration script).
 *
 * Idempotent — MERGE upserts each (role, module, field) row to can_edit=1.
 *
 * Run: npx tsx scripts/seed-cce-field-permissions.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';
import { FIELD_MODULES } from '../src/lib/fieldPermissionCatalog';

const ROLE = 'cce';
const MODULE = 'detailing';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_field_permissions' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_field_permissions (
        role VARCHAR(30) NOT NULL,
        module VARCHAR(50) NOT NULL,
        field_name VARCHAR(100) NOT NULL,
        can_edit BIT NOT NULL DEFAULT 0,
        CONSTRAINT PK_fc_field_permissions PRIMARY KEY (role, module, field_name)
      );
    END
  `);

  const detailing = FIELD_MODULES.find((m) => m.module === MODULE);
  if (!detailing) throw new Error(`Module ${MODULE} missing from FIELD_MODULES catalog`);

  for (const field of detailing.fields) {
    await pool.request()
      .input('role', sql.VarChar(30), ROLE)
      .input('module', sql.VarChar(50), MODULE)
      .input('field', sql.VarChar(100), field.key)
      .query(`
        MERGE fc_field_permissions AS t
        USING (SELECT @role AS role, @module AS module, @field AS field_name) AS s
        ON t.role = s.role AND t.module = s.module AND t.field_name = s.field_name
        WHEN MATCHED THEN UPDATE SET can_edit = 1
        WHEN NOT MATCHED THEN INSERT (role, module, field_name, can_edit) VALUES (@role, @module, @field, 1);
      `);
    console.log(`granted ${ROLE}::${MODULE}::${field.key}`);
  }

  console.log(`Done — ${detailing.fields.length} fields granted. Permission cache refreshes within 60s; restart not required.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
