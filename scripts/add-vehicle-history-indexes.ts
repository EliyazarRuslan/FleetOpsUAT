/**
 * Idempotent migration: indexes for the Vehicle History federated timeline
 * (/vehicle-history). Every source query filters on vehicle + date; these are
 * the hot columns the vh-server audit found unindexed. Each CREATE is guarded
 * so re-running is a no-op, and the app works without them (queries are
 * TOP-capped and window-bounded) — they only matter for multi-year lookups on
 * busy vehicles and for fc_audit_log, which currently has NO index at all.
 *
 * Run (manual, after sign-off):
 *   DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/add-vehicle-history-indexes.ts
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
    requestTimeout: 300_000,
  } satisfies sql.config;
}

/** table → [indexName, columns] pairs. */
const INDEXES: Array<[table: string, name: string, columns: string]> = [
  ['fc_audit_log', 'IX_fc_audit_log_module_record', '(module, record_id) INCLUDE (created_at)'],
  ['fc_audit_log', 'IX_fc_audit_log_created_at', '(created_at)'],
  ['fc_detailing_jobs', 'IX_fc_detailing_jobs_vehicle', '(vehicle_number)'],
  ['fc_detailing_jobs', 'IX_fc_detailing_jobs_repl_vehicle', '(replacement_vehicle)'],
  ['fc_accident_cases', 'IX_fc_accident_cases_vehicle_no', '(vehicle_number)'],
  ['fc_lta_inspections', 'IX_fc_lta_inspections_vehicle_no', '(vehicle_number)'],
  ['jobs', 'IX_jobs_source_vehicle', '(source_vehicle_id)'],
  ['inspections', 'IX_inspections_vehicle_regno', '(vehicle_regno)'],
  ['inspection_photos', 'IX_inspection_photos_inspection', '(inspection_id)'],
  ['fc_fleet_listing', 'IX_fc_fleet_listing_vehicle_no', '(vehicle_no)'],
];

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  for (const [table, name, columns] of INDEXES) {
    // Guard: table must exist AND the column set must be valid — a missing
    // table (environment drift) is reported, never fatal.
    try {
      const result = await pool.request().query(`
        IF OBJECT_ID('${table}', 'U') IS NULL
          SELECT 'missing-table' AS outcome;
        ELSE IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${name}' AND object_id = OBJECT_ID('${table}'))
          SELECT 'exists' AS outcome;
        ELSE
        BEGIN
          CREATE INDEX ${name} ON ${table} ${columns};
          SELECT 'created' AS outcome;
        END
      `);
      const outcome = result.recordset?.[0]?.outcome ?? 'created';
      console.log(`${outcome === 'created' ? '+' : outcome === 'exists' ? '=' : '!'} ${table}.${name} — ${outcome}`);
    } catch (err) {
      console.error(`! ${table}.${name} — failed:`, err instanceof Error ? err.message : err);
    }
  }

  await pool.close();
  console.log('Done. (+ created, = already existed, ! skipped/failed)');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
