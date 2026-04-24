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
    SELECT id, status, task_status, runner_status, vehicle_number
    FROM fc_detailing_jobs
    WHERE id IN (SELECT job_id FROM fc_runner_submissions)
  `);
  for (const row of r.recordset) console.log(row);
  await pool.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
