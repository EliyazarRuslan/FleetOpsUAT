/**
 * Idempotent migration: phone notifications (the bell) + web push.
 *
 *   fc_mobile_notifications       one row per alert shown in a CCR's bell
 *                                 (job assigned, test alert, …)
 *   fc_mobile_push_subscriptions  one row per phone/browser that turned on
 *                                 push alerts (Web Push endpoint + keys)
 *
 * Safe to deploy the code first: until this runs, the bell shows an empty
 * list and job assignment skips the alert (logged once per call).
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-mobile-notifications.ts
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
    IF OBJECT_ID('fc_mobile_notifications', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_mobile_notifications (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        mobile_user_id  NVARCHAR(100) NOT NULL,
        kind            VARCHAR(32)   NOT NULL,  -- JOB_ASSIGNED | TEST
        title           NVARCHAR(200) NOT NULL,
        body            NVARCHAR(500) NULL,
        url             NVARCHAR(500) NULL,      -- in-app path, always /m/...
        dedupe_key      NVARCHAR(200) NULL,      -- e.g. DETAILING:<job id>:<visit>
        created_at      DATETIME2     NOT NULL CONSTRAINT df_fc_mobile_notifications_at DEFAULT GETDATE(),
        read_at         DATETIME2     NULL
      );
      CREATE INDEX IX_fc_mobile_notifications_user ON fc_mobile_notifications(mobile_user_id, created_at DESC);
    END
  `);
  console.log('fc_mobile_notifications ready.');

  await pool.request().query(`
    IF OBJECT_ID('fc_mobile_push_subscriptions', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_mobile_push_subscriptions (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        mobile_user_id  NVARCHAR(100)  NOT NULL,
        endpoint        NVARCHAR(1000) NOT NULL,
        endpoint_hash   CHAR(64)       NOT NULL,  -- sha256(endpoint): unique key (endpoint is too long to index)
        p256dh          NVARCHAR(200)  NOT NULL,
        auth            NVARCHAR(100)  NOT NULL,
        user_agent      NVARCHAR(300)  NULL,
        created_at      DATETIME2      NOT NULL CONSTRAINT df_fc_mobile_push_subs_at DEFAULT GETDATE(),
        last_success_at DATETIME2      NULL
      );
      CREATE UNIQUE INDEX UX_fc_mobile_push_subs_endpoint ON fc_mobile_push_subscriptions(endpoint_hash);
      CREATE INDEX IX_fc_mobile_push_subs_user ON fc_mobile_push_subscriptions(mobile_user_id);
    END
  `);
  console.log('fc_mobile_push_subscriptions ready.');

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
