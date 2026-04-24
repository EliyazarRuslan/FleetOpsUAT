import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';

async function main() {
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_SERVER || '',
    port: parseInt(process.env.DB_PORT || '1433'),
    database: process.env.DB_NAME || '',
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD || '',
    options: { encrypt: false, trustServerCertificate: true },
  }).connect();

  const r = await pool.request().query(`
    UPDATE fc_detailing_jobs
    SET status = 'COMPLETED', updated_at = GETDATE()
    WHERE id IN (SELECT job_id FROM fc_runner_submissions)
      AND (status IS NULL OR status <> 'COMPLETED')
  `);
  console.log(`Updated ${r.rowsAffected[0]} job(s) to COMPLETED`);
  await pool.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
