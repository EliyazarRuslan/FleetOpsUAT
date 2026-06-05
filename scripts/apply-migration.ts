import 'dotenv/config';
import * as fs from 'node:fs';
import * as path from 'node:path';
import sql from 'mssql';

const MIG_NAME = process.argv[2] ?? '202605260900_fleetops_flow_closure';
const MIG_DIR = path.resolve(process.cwd(), 'prisma/migrations', MIG_NAME);

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/);
  if (!m) throw new Error('Bad DATABASE_URL');
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(
    paramStr.split(';').filter(Boolean).map((kv) => {
      const i = kv.indexOf('=');
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  return {
    server,
    port: Number(portStr),
    database: params.database,
    user: params.user,
    password: params.password,
    options: {
      encrypt: params.encrypt !== 'false',
      trustServerCertificate: params.trustServerCertificate === 'true',
      enableArithAbort: true,
    },
    requestTimeout: 120_000,
  } satisfies sql.config;
}

async function run() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL missing');
  const sqlText = fs.readFileSync(path.join(MIG_DIR, 'migration.sql'), 'utf8');

  console.log(`[apply-migration] connecting to ${url.split('@')[1] ?? url.split(';')[0]}`);
  const pool = await sql.connect(parseUrl(url));
  try {
    const batches = sqlText
      .split(/^GO\s*$/m)
      .map((b) => b.trim())
      .filter(Boolean);
    if (batches.length === 0) batches.push(sqlText);
    let i = 0;
    for (const batch of batches) {
      i++;
      console.log(`[apply-migration] batch ${i}/${batches.length} (${batch.length} chars)`);
      await pool.request().batch(batch);
    }
    console.log('[apply-migration] all batches applied');

    const tables = await pool.request().query<{ name: string }>(
      `SELECT name FROM sys.tables WHERE name IN
        ('fc_call_intakes','fc_tow_vendors','fc_tow_dispatches','fc_vouchers','fc_customer_charges','fc_cce_followups')
       ORDER BY name`,
    );
    console.log('[apply-migration] tables present:', tables.recordset.map((r) => r.name));

    const cols = await pool.request().query<{ name: string }>(
      `SELECT name FROM sys.columns WHERE object_id = OBJECT_ID('jobs')
       AND name IN ('is_self_collect','self_collect_ready_at','self_collected_at','assigned_sales_exec_id','open_rental_accepted_at')
       ORDER BY name`,
    );
    console.log('[apply-migration] jobs new cols:', cols.recordset.map((r) => r.name));

    await pool.request()
      .input('mig', sql.NVarChar(255), '202605260900_fleetops_flow_closure')
      .query(`
        IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = '_prisma_migrations')
          PRINT '[apply-migration] _prisma_migrations table absent; skipping bookkeeping';
        ELSE IF NOT EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name = @mig)
          INSERT INTO _prisma_migrations(id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
          VALUES (LOWER(CONVERT(varchar(36), NEWID())), 'manual-apply', GETUTCDATE(), @mig, NULL, NULL, GETUTCDATE(), 1);
      `);
    console.log('[apply-migration] done');
  } finally {
    await pool.close();
  }
}

run().catch((e) => {
  console.error('[apply-migration] FAILED', e);
  process.exit(1);
});
