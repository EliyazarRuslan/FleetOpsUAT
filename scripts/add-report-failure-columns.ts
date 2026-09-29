/**
 * Idempotent migration: failed-visit pay columns on detailing_reports.
 * A failed visit files an auto report row (the $2 per detail, plus the $12
 * major claim when eligible) that the Timesheet day receipt shows as FAILED;
 * the CCE reviews it (OK, or DEDUCT with a reason).
 *
 *   failed_at            when the visit was marked failed (NULL = normal row)
 *   failed_by            who marked it, e.g. "Ravi Kumar (CCR)" / "Alice Tan (CCE)"
 *   failure_reason       the failure reason entered at the time
 *   failure_reviewed_at  CCE tapped OK in the day receipt
 *   failure_reviewed_by  who reviewed it
 *
 * MUST run before the code that selects these columns deploys — the
 * Timesheet day receipt and the auto-claim queries read them.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-report-failure-columns.ts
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

  for (const [name, type] of [
    ['failed_at', 'DATETIME2'],
    ['failed_by', 'NVARCHAR(255)'],
    ['failure_reason', 'NVARCHAR(400)'],
    ['failure_reviewed_at', 'DATETIME2'],
    ['failure_reviewed_by', 'NVARCHAR(255)'],
  ] as const) {
    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('detailing_reports') AND name = '${name}'
      )
      BEGIN
        ALTER TABLE detailing_reports ADD ${name} ${type} NULL;
      END
    `);
    console.log(`detailing_reports.${name} ready.`);
  }

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
