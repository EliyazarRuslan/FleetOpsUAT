/**
 * Import GBCR active customers + agreements from Fabric (Maximo mirror).
 *
 * Connects to Fabric SQL endpoint via Azure AD, pulls pluspagreement + pluspcustomer
 * for gb_entity='GBCR' and status='ACTIVE', imports into fc_customers table.
 *
 * Usage: npx tsx scripts/import-customers-fabric.ts [--dry-run]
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

// ── Fabric connection (Azure AD) ─────────────────────────────────────
async function getFabricPool(): Promise<sql.ConnectionPool> {
  const endpoint = process.env.FABRIC_SQL_ENDPOINT;
  if (!endpoint) throw new Error('FABRIC_SQL_ENDPOINT not set');

  const config: sql.config = {
    server: endpoint,
    database: process.env.FABRIC_MX_DATABASE || 'GBMXDB01V',
    authentication: {
      type: 'azure-active-directory-default',
      options: {},
    },
    options: {
      encrypt: true,
      port: 1433,
    },
    requestTimeout: 120000,
    connectionTimeout: 30000,
  };

  console.log(`   Connecting to Fabric: ${endpoint}`);
  return new sql.ConnectionPool(config).connect();
}

// ── Local DB connection ──────────────────────────────────────────────
async function getLocalPool(): Promise<sql.ConnectionPool> {
  const config: sql.config = {
    server: process.env.DB_SERVER || 'GBITR01V.goldbell.com.sg',
    port: parseInt(process.env.DB_PORT || '1433'),
    database: process.env.DB_NAME || 'GBCR_Platform',
    user: process.env.DB_USER || 'ReadUser',
    password: process.env.DB_PASSWORD || 'G0ldBell123',
    options: { encrypt: false, trustServerCertificate: true },
  };
  return new sql.ConnectionPool(config).connect();
}

async function main() {
  console.log('📥 GBCR Customer Import from Fabric');
  console.log(`   Mode: ${DRY_RUN ? '🔍 DRY RUN' : '💾 LIVE'}\n`);

  // Connect to Fabric
  const fabric = await getFabricPool();
  console.log('   ✅ Connected to Fabric\n');

  // Pull distinct GBCR customers with active agreements
  console.log('   Querying active GBCR agreements...');
  const result = await fabric.request().query(`
    SELECT
      a.customer AS customer_code,
      c.name AS customer_name,
      c.streetaddress AS address,
      c.city AS phone,
      c.companyphone AS company_phone,
      c.gb_email AS email,
      COUNT(*) AS agreement_count,
      MIN(a.startdate) AS earliest_start,
      MAX(a.enddate) AS latest_end,
      STRING_AGG(CAST(a.agreement AS NVARCHAR(MAX)), ', ') AS agreements,
      MAX(a.gb_salesmancode) AS salesman
    FROM dbo.pluspagreement a
    LEFT JOIN dbo.pluspcustomer c ON c.customer = a.customer AND c.gb_siteid = 'GBCR'
    WHERE a.gb_entity = 'GBCR' AND a.status = 'ACTIVE'
      AND a.gb_salesmancode IS NOT NULL AND a.gb_salesmancode != ''
      AND a.enddate IS NOT NULL
    GROUP BY a.customer, c.name, c.streetaddress, c.city, c.companyphone, c.gb_email
    ORDER BY c.name
  `);

  const customers = result.recordset;
  console.log(`   Found: ${customers.length} distinct customers\n`);

  if (DRY_RUN) {
    customers.slice(0, 10).forEach((c: Record<string, unknown>) => {
      console.log(`   ${c.customer_code} | ${c.customer_name} | ${c.agreement_count} agreements | ${c.salesman}`);
    });
    console.log(`\n   ... and ${Math.max(0, customers.length - 10)} more`);
    await fabric.close();
    console.log('\n✅ Dry run done');
    return;
  }

  // Connect to local DB
  const local = await getLocalPool();

  // Ensure new agreement columns exist (idempotent).
  await local.request().batch(`
    IF COL_LENGTH('fc_agreements', 'malaysia_excess') IS NULL
      ALTER TABLE fc_agreements ADD malaysia_excess DECIMAL(12, 2) NULL;
    IF COL_LENGTH('fc_agreements', 'windscreen_excess') IS NULL
      ALTER TABLE fc_agreements ADD windscreen_excess DECIMAL(12, 2) NULL;
    IF COL_LENGTH('fc_agreements', 'asset_registration_no') IS NULL
      ALTER TABLE fc_agreements ADD asset_registration_no NVARCHAR(50) NULL;
  `);
  console.log('   Schema check: fc_agreements columns ready (excess + asset_registration_no)');

  // Clear and insert
  await local.request().query('DELETE FROM fc_customers');
  console.log('   Cleared existing customers');

  let inserted = 0;
  const batchSize = 50;
  for (let i = 0; i < customers.length; i += batchSize) {
    const batch = customers.slice(i, i + batchSize);
    const values = batch.map((c: Record<string, unknown>) => {
      const esc = (v: unknown) => {
        if (v === null || v === undefined || v === '') return 'NULL';
        return `N'${String(v).replace(/'/g, "''")}'`;
      };
      // Truncate agreements list to 4000 chars
      const agr = String(c.agreements || '').substring(0, 4000);
      return `(${esc(cuid())}, ${esc(c.customer_code)}, ${esc(c.customer_name)}, ${esc(c.address)}, ${esc(c.phone)}, ${esc(c.company_phone)}, ${esc(c.email)}, ${c.agreement_count || 0}, ${c.earliest_start ? `'${new Date(c.earliest_start as string).toISOString()}'` : 'NULL'}, ${c.latest_end ? `'${new Date(c.latest_end as string).toISOString()}'` : 'NULL'}, ${esc(agr)}, ${esc(c.salesman)}, GETDATE(), GETDATE())`;
    }).join(',\n');

    await local.request().query(`
      INSERT INTO fc_customers (id, customer_code, customer_name, address, phone, company_phone, email, agreement_count, earliest_start, latest_end, agreements, salesman, created_at, updated_at)
      VALUES ${values}
    `);
    inserted += batch.length;
    if (inserted % 200 === 0) console.log(`   ... ${inserted}`);
  }

  console.log(`   ✅ Inserted: ${inserted} customers`);

  // ── Import individual agreements ───────────────────────────────────
  console.log('\n   Querying individual agreements...');

  // Pull latest gb_cavehicles revision per agreement (canum = agreement).
  // Columns gb_malayexcess / gb_windexcess are varchar → TRY_CAST to decimal.
  // Also populate asset_num from v.vehiclenum since pluspagreement.assetnum
  // is always NULL for GBCR ACTIVE.
  const agrResult = await fabric.request().query(`
    SELECT
      a.agreement, a.customer, a.status, a.startdate, a.enddate,
      a.gb_salesmancode AS salesman,
      COALESCE(NULLIF(a.assetnum, ''), v.vehiclenum) AS assetnum,
      a.billcycle, a.gb_numberofterms AS period_of_hire,
      a.gb_unitrate AS unit_rate, a.gb_rentalamount AS rental_amount,
      a.gb_depositamount AS deposit_amount, a.gb_advbillcount AS advance_bill_count,
      a.lastbilldate AS last_bill_date, a.gb_transportcharges AS transport_charges,
      a.gb_liquidateddamage AS liquidated_damage,
      a.gb_deliveryorderno AS delivery_order_no, a.gb_customerpono AS customer_po_no,
      a.gb_creditnote AS credit_note,
      a.gb_3ppdinsure AS third_party_damage, a.gb_3ppdinsureexcess AS third_party_excess,
      a.gb_owndamageexcess AS own_damage_excess,
      TRY_CAST(v.gb_malayexcess AS DECIMAL(12,2)) AS malaysia_excess,
      TRY_CAST(v.gb_windexcess AS DECIMAL(12,2)) AS windscreen_excess,
      v.gb_assetregistrationno AS asset_registration_no,
      a.gb_airsideinsurance AS airside_insurance,
      a.gb_collisondamage AS collision_damage,
      a.gb_personaccidentinsure AS personal_accident_insurance,
      a.gb_gstrate AS gst_rate,
      c.name AS customer_name
    FROM dbo.pluspagreement a
    LEFT JOIN dbo.pluspcustomer c ON c.customer = a.customer AND c.gb_siteid = 'GBCR'
    OUTER APPLY (
      SELECT TOP 1 vehiclenum, gb_malayexcess, gb_windexcess, gb_assetregistrationno
      FROM dbo.gb_cavehicles
      WHERE canum = a.agreement
      ORDER BY carevisionnum DESC
    ) v
    WHERE a.gb_entity = 'GBCR' AND a.status = 'ACTIVE'
      AND a.gb_salesmancode IS NOT NULL AND a.gb_salesmancode != ''
      AND a.enddate IS NOT NULL
    ORDER BY a.customer, a.agreement
  `);

  const agreements = agrResult.recordset;
  console.log(`   Found: ${agreements.length} agreements`);

  await local.request().query('DELETE FROM fc_agreements');
  console.log('   Cleared existing agreements');

  let agrInserted = 0;
  for (let i = 0; i < agreements.length; i += batchSize) {
    const batch = agreements.slice(i, i + batchSize);
    const values = batch.map((a: Record<string, unknown>) => {
      const esc = (v: unknown) => {
        if (v === null || v === undefined || v === '') return 'NULL';
        return `N'${String(v).replace(/'/g, "''")}'`;
      };
      const num = (v: unknown) => (v !== null && v !== undefined ? String(v) : 'NULL');
      const dt = (v: unknown) => (v ? `'${new Date(v as string).toISOString()}'` : 'NULL');
      return `(${esc(cuid())}, ${esc(a.agreement)}, ${esc(a.customer)}, ${esc(a.customer_name)}, ${esc(a.status)}, ${dt(a.startdate)}, ${dt(a.enddate)}, ${esc(a.salesman)}, ${esc(a.assetnum)}, ${esc(a.billcycle)}, ${num(a.period_of_hire)}, ${num(a.unit_rate)}, ${num(a.rental_amount)}, ${num(a.deposit_amount)}, ${num(a.advance_bill_count)}, ${dt(a.last_bill_date)}, ${esc(a.transport_charges)}, ${num(a.liquidated_damage)}, ${esc(a.delivery_order_no)}, ${esc(a.customer_po_no)}, ${esc(a.credit_note)}, ${num(a.third_party_damage)}, ${num(a.third_party_excess)}, ${num(a.own_damage_excess)}, ${num(a.malaysia_excess)}, ${num(a.windscreen_excess)}, ${esc(a.asset_registration_no)}, ${esc(a.airside_insurance)}, ${esc(a.collision_damage)}, ${esc(a.personal_accident_insurance)}, ${num(a.gst_rate)}, GETDATE())`;
    }).join(',\n');

    await local.request().query(`
      INSERT INTO fc_agreements (id, agreement, customer_code, customer_name, status, startdate, enddate, salesman, asset_num, bill_cycle, period_of_hire, unit_rate, rental_amount, deposit_amount, advance_bill_count, last_bill_date, transport_charges, liquidated_damage, delivery_order_no, customer_po_no, credit_note, third_party_damage, third_party_excess, own_damage_excess, malaysia_excess, windscreen_excess, asset_registration_no, airside_insurance, collision_damage, personal_accident_insurance, gst_rate, created_at)
      VALUES ${values}
    `);
    agrInserted += batch.length;
    if (agrInserted % 500 === 0) console.log(`   ... ${agrInserted}`);
  }

  console.log(`   ✅ Inserted: ${agrInserted} agreements`);

  await fabric.close();
  await local.close();
  console.log('\n✅ Done');
}

main().catch((err) => { console.error('❌', err.message || err); process.exit(1); });
