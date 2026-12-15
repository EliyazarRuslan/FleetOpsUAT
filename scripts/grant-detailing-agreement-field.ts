import dotenv from 'dotenv';
import { getPool } from '../src/lib/db';

dotenv.config({ path: '.env.local' });

async function main() {
  const pool = await getPool();
  const result = await pool.request().query(`
    DECLARE @eligible TABLE (role nvarchar(255), module nvarchar(255));
    INSERT INTO @eligible SELECT DISTINCT role, module FROM fc_field_permissions
      WHERE module = 'detailing' AND field_name = 'vehicleModel' AND can_edit = 1;
    DECLARE @added TABLE (role nvarchar(255));
    MERGE fc_field_permissions WITH (HOLDLOCK) AS target
    USING @eligible AS src
    ON target.role = src.role AND target.module = src.module AND target.field_name = 'agreementNo'
    WHEN NOT MATCHED THEN INSERT (role, module, field_name, can_edit)
      VALUES (src.role, src.module, 'agreementNo', 1)
    OUTPUT inserted.role INTO @added;
    SELECT e.role, a.role AS added FROM @eligible e LEFT JOIN @added a ON a.role = e.role;`);
  const inserted = result.recordset.filter(row => row.added);
  console.log('Agreement grants already present:', result.recordset.length - inserted.length);
  for (const row of inserted) console.log('Inserted:', row.role);
  process.exit(0);
}

main().catch((error) => { console.error('Agreement grant failed:', error instanceof Error ? error.message : String(error)); process.exit(1); });
