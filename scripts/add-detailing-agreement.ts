import dotenv from 'dotenv';
import { getPool } from '../src/lib/db';

dotenv.config({ path: '.env.local' });

async function main() {
  const pool = await getPool();
  const columns = {
    agreement_no: 'NVARCHAR(50)', agreement_status: 'VARCHAR(24)',
    agreement_source: 'VARCHAR(16)', agreement_checked_at: 'DATETIME2',
  };
  for (const [name, type] of Object.entries(columns)) {
    const result = await pool.request().query(`
      IF COL_LENGTH('dbo.fc_detailing_jobs', '${name}') IS NULL
      BEGIN
        ALTER TABLE dbo.fc_detailing_jobs ADD ${name} ${type} NULL;
        SELECT 1 AS added;
      END ELSE SELECT 0 AS added;`);
    console.log(name, result.recordset[0].added ? 'added' : 'already exists');
  }
  process.exit(0);
}

main().catch((error) => { console.error('Agreement migration failed:', error instanceof Error ? error.message : String(error)); process.exit(1); });
