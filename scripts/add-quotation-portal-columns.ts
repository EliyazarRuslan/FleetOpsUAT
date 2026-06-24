/**
 * Idempotent migration: add workshop-portal columns to `quotations`.
 *
 *   pdf_url  NVARCHAR(500) — attached PDF (served via /api/files/<path>)
 *   source   NVARCHAR(20)  — 'WORKSHOP_PORTAL' for externally-submitted quotes
 *
 * Run: DOTENV_CONFIG_PATH=.env.local tsx -r dotenv/config scripts/add-quotation-portal-columns.ts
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
    IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('quotations') AND name = 'pdf_url')
      ALTER TABLE quotations ADD pdf_url NVARCHAR(500) NULL;
    IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('quotations') AND name = 'source')
      ALTER TABLE quotations ADD source NVARCHAR(20) NULL;
  `);
  console.log('quotations.pdf_url + quotations.source ready.');
  await pool.close();
}

run().catch((err) => { console.error(err); process.exit(1); });
