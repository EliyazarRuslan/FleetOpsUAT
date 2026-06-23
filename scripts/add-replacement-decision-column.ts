/**
 * Idempotent migration: add replacement_decision column to fc_detailing_jobs.
 *
 * Module D — captures the explicit Traffic "replacement vehicle Yes/No" decision.
 *   - replacement_vehicle set        ⇒ YES (assigned, handled via /api/fleet/replacements)
 *   - replacement_decision = 'NONE'  ⇒ NO (reviewed, no replacement needed)
 *   - both empty                     ⇒ pending decision
 *
 * Run: DOTENV_CONFIG_PATH=.env.local tsx -r dotenv/config scripts/add-replacement-decision-column.ts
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
      WHERE object_id = OBJECT_ID('fc_detailing_jobs') AND name = 'replacement_decision'
    )
    BEGIN
      ALTER TABLE fc_detailing_jobs ADD replacement_decision NVARCHAR(20) NULL;
    END
  `);

  console.log('fc_detailing_jobs.replacement_decision ready.');
  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
