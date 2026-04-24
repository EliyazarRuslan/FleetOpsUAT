import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';

// Split into separate batches — ALTER column must commit before
// index or sequence reference it (no GO support in .batch() beyond simple statements).
const DDL_ADD_COL = `
IF COL_LENGTH('fc_runner_tokens', 'job_ref') IS NULL
  ALTER TABLE fc_runner_tokens ADD job_ref VARCHAR(20);
`;

const DDL_INDEX = `
IF NOT EXISTS (
  SELECT 1 FROM sys.indexes WHERE name = 'uq_runner_tokens_job_ref' AND object_id = OBJECT_ID('fc_runner_tokens')
)
  EXEC('CREATE UNIQUE INDEX uq_runner_tokens_job_ref ON fc_runner_tokens(job_ref) WHERE job_ref IS NOT NULL');
`;

const DDL_SEQ = `
IF NOT EXISTS (SELECT 1 FROM sys.sequences WHERE name = 'seq_crsvc_job_ref')
  CREATE SEQUENCE seq_crsvc_job_ref AS INT START WITH 1 INCREMENT BY 1;
`;

async function main() {
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_SERVER || '',
    port: parseInt(process.env.DB_PORT || '1433'),
    database: process.env.DB_NAME || '',
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD || '',
    options: { encrypt: false, trustServerCertificate: true },
  }).connect();

  await pool.request().batch(DDL_ADD_COL);
  console.log('Column added');
  await pool.request().batch(DDL_INDEX);
  console.log('Index created');
  await pool.request().batch(DDL_SEQ);
  console.log('Sequence created');

  const r = await pool.request().query(`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME='fc_runner_tokens' AND COLUMN_NAME='job_ref'
  `);
  console.log('job_ref col:', r.recordset.length > 0 ? 'exists' : 'MISSING');

  await pool.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
