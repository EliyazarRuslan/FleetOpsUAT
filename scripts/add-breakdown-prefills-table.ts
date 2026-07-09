/**
 * Idempotent migration: create fc_breakdown_prefills.
 *
 * Stores the CCE-entered SRT form payload per breakdown case (JSON of the
 * 27-field BreakdownFormState). Written from the desktop Recoveries page
 * before "Send Runner Link"; read by /api/mobile/assignments to pre-populate
 * the mobile runner form.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local tsx -r dotenv/config scripts/add-breakdown-prefills-table.ts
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
    IF OBJECT_ID('fc_breakdown_prefills', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_breakdown_prefills (
        breakdown_case_id NVARCHAR(100) NOT NULL PRIMARY KEY,
        payload NVARCHAR(MAX) NOT NULL,
        updated_by INT NULL,
        updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      );
    END
  `);

  console.log('fc_breakdown_prefills ready.');
  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
