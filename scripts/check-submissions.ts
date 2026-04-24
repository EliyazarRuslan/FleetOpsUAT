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
    SELECT TOP 10 id, job_id, approval_status, trip_allowance_total,
                  num_details, veh_expense_declared, rpl_expense_declared,
                  submitted_at
    FROM fc_runner_submissions
    ORDER BY submitted_at DESC
  `);
  console.log('Submissions:');
  for (const row of r.recordset) console.log(row);

  const p = await pool.request().query(`SELECT TOP 10 submission_id, kind, storage_path FROM fc_runner_submission_photos ORDER BY id DESC`);
  console.log('\nPhotos:');
  for (const row of p.recordset) console.log(row);

  await pool.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
