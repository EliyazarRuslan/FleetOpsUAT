/**
 * Idempotent migration: create fc_user_preferences.
 *
 * Generic per-user UI preference store (JSON values keyed by preference
 * name) — first consumer is the collapsed-groups state on the Vehicle
 * Availability & Replacement tabs, so each login keeps their own
 * collapse/expand layout.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-user-preferences-table.ts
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
    IF OBJECT_ID('fc_user_preferences', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_user_preferences (
        user_id INT NOT NULL,
        pref_key NVARCHAR(100) NOT NULL,
        value NVARCHAR(MAX) NULL,            -- JSON
        updated_at DATETIME2 DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_fc_user_preferences PRIMARY KEY (user_id, pref_key)
      );
    END
  `);
  console.log('fc_user_preferences table ready.');

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
