/**
 * Idempotent migration: create fc_slot_capacity and seed it from SLOT_LIMITS.
 *
 * Traffic-editable capacity per timed planner lane (Command Center slot header
 * → capacity pill → PATCH /api/detailing/slots). The app also creates and
 * seeds this table lazily on first read, so running this script is optional —
 * it exists so the table can be provisioned ahead of a deploy and inspected
 * like every other fc_* table.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-slot-capacity-table.ts
 */
import sql from 'mssql';
import { SLOT_LIMITS } from '../src/lib/detailingSlots';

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
    IF OBJECT_ID('fc_slot_capacity', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_slot_capacity (
        slot_key VARCHAR(10) NOT NULL PRIMARY KEY,
        capacity INT NOT NULL,
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
    END
  `);
  console.log('fc_slot_capacity table ready.');

  // Seed only what is missing — an existing row is Traffic's own setting.
  for (const [slot, capacity] of Object.entries(SLOT_LIMITS)) {
    await pool.request()
      .input('slot', sql.VarChar(10), slot)
      .input('cap', sql.Int, capacity)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM fc_slot_capacity WHERE slot_key = @slot)
          INSERT INTO fc_slot_capacity (slot_key, capacity) VALUES (@slot, @cap);
      `);
  }
  const rows = await pool.request().query('SELECT slot_key, capacity FROM fc_slot_capacity ORDER BY slot_key');
  console.table(rows.recordset);

  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
