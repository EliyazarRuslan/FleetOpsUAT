/**
 * Import GBCR vehicles from Fabric (Maximo mirror).
 * Filters: siteid='GBCR', has gb_fixedasset, not DECOMMISSIONED/SOLD.
 *
 * Usage: npx tsx scripts/import-vehicles-fabric.ts [--dry-run]
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';
import crypto from 'crypto';

const DRY_RUN = process.argv.includes('--dry-run');

function cuid(): string {
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(8).toString('hex');
  return `c${ts}${rand}`;
}

async function getFabricPool(): Promise<sql.ConnectionPool> {
  const endpoint = process.env.FABRIC_SQL_ENDPOINT;
  if (!endpoint) throw new Error('FABRIC_SQL_ENDPOINT not set');
  return new sql.ConnectionPool({
    server: endpoint,
    database: process.env.FABRIC_MX_DATABASE || 'GBMXDB01V',
    authentication: { type: 'azure-active-directory-default', options: {} },
    options: { encrypt: true, port: 1433 },
    requestTimeout: 120000,
    connectionTimeout: 30000,
  }).connect();
}

async function getLocalPool(): Promise<sql.ConnectionPool> {
  return new sql.ConnectionPool({
    server: process.env.DB_SERVER || 'GBITR01V.goldbell.com.sg',
    port: parseInt(process.env.DB_PORT || '1433'),
    database: process.env.DB_NAME || 'GBCR_Platform',
    user: process.env.DB_USER || 'ReadUser',
    password: process.env.DB_PASSWORD || 'G0ldBell123',
    options: { encrypt: false, trustServerCertificate: true },
  }).connect();
}

async function main() {
  console.log('📥 GBCR Vehicle Import from Fabric');
  console.log(`   Mode: ${DRY_RUN ? '🔍 DRY RUN' : '💾 LIVE'}\n`);

  const fabric = await getFabricPool();
  console.log('   ✅ Connected to Fabric\n');

  console.log('   Querying GBCR vehicles (siteid=GBCR, has fixed asset, not DECOM/SOLD)...');
  const result = await fabric.request().query(`
    SELECT
      assetnum AS vehicle_number,
      description,
      gb_vehiclemodel AS model,
      gb_fixedasset AS fixed_asset_id,
      gb_iunumber AS iu_number,
      status,
      gb_fueltype AS fuel_type,
      gb_bodycolor AS body_color,
      gb_vehiclechassisno AS chassis_no,
      gb_engineno AS engine_no,
      gb_salesman AS salesman,
      gb_coeexpirydate AS coe_expiry,
      gb_lastinspectdate AS last_inspect_date,
      gb_nextinspectdate AS next_inspect_date,
      pluspcustomer AS customer_code,
      gb_customeragreement AS agreement
    FROM dbo.asset
    WHERE siteid = 'GBCR'
      AND gb_fixedasset LIKE 'FA-GBCR%'
      AND status NOT IN ('DECOMMISSIONED', 'SOLD')
    ORDER BY assetnum
  `);

  const vehicles = result.recordset;
  console.log(`   Found: ${vehicles.length} vehicles\n`);

  if (DRY_RUN) {
    vehicles.slice(0, 10).forEach((v: Record<string, unknown>) => {
      console.log(`   ${v.vehicle_number} | ${v.model || v.description} | ${v.status} | FA:${v.fixed_asset_id}`);
    });
    console.log(`\n   ... and ${Math.max(0, vehicles.length - 10)} more`);
    await fabric.close();
    console.log('\n✅ Dry run done');
    return;
  }

  const local = await getLocalPool();

  // Delete existing and re-insert
  await local.request().query('DELETE FROM vehicle_events');
  await local.request().query('DELETE FROM vehicle_servicing');
  await local.request().query('DELETE FROM workshop_jobs');
  await local.request().query('DELETE FROM vehicle_statuses');
  await local.request().query('DELETE FROM fc_vehicle_overrides');
  await local.request().query('DELETE FROM import_rows');
  await local.request().query('DELETE FROM exception_items');
  // Domain table FKs
  await local.request().query('DELETE FROM fc_lta_inspections');
  await local.request().query('DELETE FROM fc_accident_cases');
  await local.request().query('DELETE FROM fc_vep_records');
  await local.request().query('DELETE FROM fc_obu_records');
  await local.request().query('DELETE FROM fc_vehicle_keys');
  await local.request().query('DELETE FROM fc_avp_records');
  await local.request().query('DELETE FROM fc_recall_campaigns');
  await local.request().query('DELETE FROM fc_fmp_records');
  await local.request().query('DELETE FROM photos');
  await local.request().query('DELETE FROM breakdown_cases');
  await local.request().query('DELETE FROM fc_replacement_assignments');
  await local.request().query('DELETE FROM jobs');
  await local.request().query('DELETE FROM vehicles');
  console.log('   Cleared existing vehicles + related data');

  // Bulk insert
  const batchSize = 50;
  let inserted = 0;
  for (let i = 0; i < vehicles.length; i += batchSize) {
    const batch = vehicles.slice(i, i + batchSize);
    const values = batch.map((v: Record<string, unknown>) => {
      const esc = (val: unknown) => {
        if (val === null || val === undefined || val === '') return 'NULL';
        return `N'${String(val).replace(/'/g, "''")}'`;
      };
      const id = cuid();
      const model = String(v.model || v.description || 'Unknown').substring(0, 255);
      return `(${esc(id)}, ${esc(v.fixed_asset_id)}, ${esc(v.vehicle_number)}, ${esc(model)}, NULL, NULL, NULL, NULL, NULL, NULL, 'FABRIC', GETDATE(), GETDATE())`;
    }).join(',\n');

    await local.request().query(`
      INSERT INTO vehicles (id, external_id, vehicle_number, model, vehicle_type, vehicle_class, location, workshop_preference, cce_owner, backup_owner, fleet_source, created_at, updated_at)
      VALUES ${values}
    `);
    inserted += batch.length;
    if (inserted % 500 === 0) console.log(`   ... ${inserted}`);
  }

  console.log(`   ✅ Inserted: ${inserted} vehicles`);

  // Re-import domain tables that have vehicle_id FKs
  console.log('\n   Re-importing domain tables to link vehicle IDs...');
  console.log('   Run: npx tsx scripts/import-fleet-domains.ts');

  await fabric.close();
  await local.close();
  console.log('\n✅ Done');
}

main().catch((err) => { console.error('❌', err.message || err); process.exit(1); });
