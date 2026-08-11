/**
 * Destructive: wipes all OPERATIONAL data, keeping auth + reference config.
 * Run a backup first (scripts/backup-all-tables.ts). Irreversible.
 *
 * Strategy: best-effort disable FK constraints, DELETE every WIPE table with a
 * retry loop (handles FK order without ALTER perms), re-enable constraints,
 * then verify every WIPE table is empty.
 *
 * Run: tsx -r dotenv/config scripts/wipe-operational-data.ts
 */
import sql from 'mssql';

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/);
  if (!m) throw new Error('Bad DATABASE_URL');
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(
    paramStr.split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()]; }),
  );
  return {
    server, port: Number(portStr), database: params.database, user: params.user, password: params.password,
    options: { encrypt: params.encrypt !== 'false', trustServerCertificate: params.trustServerCertificate === 'true', enableArithAbort: true },
    requestTimeout: 300_000,
  } satisfies sql.config;
}

// Auth + roles + reference config + masters — preserved. Everything else
// (jobs, cases, audit, tokens, vouchers, claims, analytics) is wiped.
const KEEP = new Set<string>([
  // auth / access control
  'users', 'mobile_users', 'mobile_devices',
  'nav_access', 'user_permissions', 'user_preferences', 'fc_user_preferences',
  'fc_field_permissions', 'fc_custom_roles', 'fc_hidden_roles', 'fc_quotation_approvers',
  // org reference
  'branches', 'vehicle_categories', 'fc_cce_users', 'fc_cce_assignments',
  'fc_workshops', 'fc_job_types', 'fc_public_holidays', 'fc_slot_capacity',
  'fc_salespersons', 'fc_pickup_runners', 'fc_runner_rates', 'fc_tow_vendors',
  'fc_vendors', 'fc_incentive_rules', 'fc_cron_settings', 'fc_pool_categories',
  // workflow definitions (instances/actions are wiped)
  'workflow_config', 'fc_workflow_processes', 'fc_workflow_steps',
  'fc_workflow_groups', 'fc_workflow_group_members', 'fc_workflow_delegates',
  // vehicle + customer masters
  'fc_fleet_listing', 'vehicles', 'vehicle_statuses', 'fc_customers',
  'fc_agreements', 'fc_obu_records', 'fc_vehicle_availability', 'fc_replacement_pool',
  'fc_standby_vehicles', 'fc_vehicle_keys', 'fc_car_track', 'fc_vep_records',
  'fc_avp_records', 'fc_fmp_records', 'fc_malaysia_vep',
  'fc_vehicle_overrides', 'vehicle_overrides',
  // bookkeeping
  'fc_sync_state', 'fc_migration_markers',
]);

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));
  const dbName = (await pool.request().query('SELECT DB_NAME() AS db')).recordset[0].db;
  console.log(`[wipe] DB=${dbName}`);

  const allTables: string[] = (await pool.request().query(
    `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME`,
  )).recordset.map((r: { TABLE_NAME: string }) => r.TABLE_NAME);

  const wipe = allTables.filter((t) => !KEEP.has(t));
  console.log(`[wipe] keeping ${allTables.length - wipe.length}, wiping ${wipe.length} tables`);

  // 1) Best-effort: disable FK constraints on wipe tables
  let disabled = false;
  try {
    for (const t of wipe) await pool.request().query(`ALTER TABLE [${t}] NOCHECK CONSTRAINT ALL`);
    disabled = true;
    console.log('[wipe] FK constraints disabled');
  } catch (e) {
    console.log('[wipe] could not disable FKs (will rely on retry order):', (e as Error).message.split('\n')[0]);
  }

  // 2) Delete with retry loop (FK-violation 547 → defer to next pass)
  let remaining = [...wipe];
  for (let pass = 1; pass <= 15 && remaining.length; pass++) {
    const blocked: string[] = [];
    let deletedThisPass = 0;
    for (const t of remaining) {
      try {
        const r = await pool.request().query(`DELETE FROM [${t}]`);
        deletedThisPass += r.rowsAffected[0] ?? 0;
      } catch (err) {
        const num = (err as { number?: number }).number;
        if (num === 547) blocked.push(t);
        else throw err;
      }
    }
    console.log(`[wipe] pass ${pass}: deleted ${deletedThisPass} rows, ${blocked.length} blocked`);
    if (blocked.length === remaining.length && deletedThisPass === 0) {
      throw new Error(`Stuck — FK cycle or perms. Blocked: ${blocked.join(', ')}`);
    }
    remaining = blocked;
  }

  // 3) Re-enable constraints (only if we disabled them)
  if (disabled) {
    for (const t of wipe) await pool.request().query(`ALTER TABLE [${t}] WITH CHECK CHECK CONSTRAINT ALL`);
    console.log('[wipe] FK constraints re-enabled & validated');
  }

  // 4) Verify
  const leftovers: string[] = [];
  for (const t of wipe) {
    const n = (await pool.request().query(`SELECT COUNT(*) AS n FROM [${t}]`)).recordset[0].n;
    if (n > 0) leftovers.push(`${t}=${n}`);
  }
  if (leftovers.length) console.log('[wipe] WARNING non-empty:', leftovers.join(', '));
  else console.log('[wipe] verified — all wiped tables are empty (0 rows)');

  console.log('[wipe] kept:', [...KEEP].filter((t) => allTables.includes(t)).join(', '));
  await pool.close();
}
run().catch((e) => { console.error(e); process.exit(1); });
