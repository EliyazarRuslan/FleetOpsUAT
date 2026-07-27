/**
 * Idempotent migration: add ready_return_at column to fc_detailing_jobs.
 *
 * Records WHEN a job entered READY_RETURN — drives the Ready To Return
 * section's "Day N" badge and its 60-day retention window. Backfills
 * existing READY_RETURN rows from updated_at so they don't vanish from the
 * section (COMPLETED rows are left NULL — they keep the legacy same-day
 * behavior instead of flooding the section retroactively).
 *
 * Run: DOTENV_CONFIG_PATH=.env.local tsx -r dotenv/config scripts/add-ready-return-at-column.ts
 */
import sql from 'mssql';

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
    server, port: Number(portStr), database: params.database,
    user: params.user, password: params.password,
    options: {
      encrypt: params.encrypt !== 'false',
      trustServerCertificate: params.trustServerCertificate === 'true',
      enableArithAbort: true,
    },
    requestTimeout: 120_000,
  } satisfies sql.config;
}

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.columns
      WHERE object_id = OBJECT_ID('fc_detailing_jobs') AND name = 'ready_return_at'
    )
    BEGIN
      ALTER TABLE fc_detailing_jobs ADD ready_return_at DATETIME2 NULL;
    END
  `);

  const backfill = await pool.request().query(`
    UPDATE fc_detailing_jobs
    SET ready_return_at = updated_at
    WHERE status = 'READY_RETURN' AND ready_return_at IS NULL
  `);

  console.log(`fc_detailing_jobs.ready_return_at ready — backfilled ${backfill.rowsAffected[0]} READY_RETURN row(s).`);
  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
