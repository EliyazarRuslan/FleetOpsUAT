/**
 * GBCR Customers sync runner.
 *
 * Builds the customer master (fc_customers) by aggregating ACTIVE rental
 * agreements from Maximo grouped by customer, joined to the pluspcustomer
 * contact master.
 *
 * Source: the Maximo database itself, through the read-only connection in
 * `@/lib/maximoDb` (MAXIMO_DB_*). Not the Fabric copy. When that connection is
 * not set, half-filled or failing, the import stops with the reason before
 * anything in the platform tables is touched.
 *
 * Callable from the manual HTTP route at /api/imports/customers/run.
 */

import crypto from 'crypto';
import sql from 'mssql';
import { getMaximoDbPool } from '@/lib/maximoDb';
import { getPool } from '@/lib/db';

import { TENANT } from '@/lib/tenant';
function cuid(): string {
  return `c${Date.now().toString(36)}${crypto.randomBytes(8).toString('hex')}`;
}
function clean(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s.length ? s : null;
}
function trunc(v: string | null, max: number): string | null {
  if (v == null) return null;
  return v.length > max ? v.slice(0, max) : v;
}

// The agreements the import is about. One text for all three reads, so the
// contact read can never leave out a customer the other two bring back.
// `alias` is the pluspagreement alias with its dot ('a.'), or '' for none.
function activeAgreementFilter(alias: string): string {
  return `${alias}gb_entity = '${TENANT.code}' AND ${alias}status = 'ACTIVE' AND ${alias}agreement NOT LIKE '%~%'`;
}

// Deduped (latest revision) ACTIVE GBCR agreements.
const AGREEMENTS_QUERY = `
  WITH ag AS (
    SELECT a.customer, a.agreement, a.startdate, a.enddate, a.gb_salesmancode,
           ROW_NUMBER() OVER (PARTITION BY a.agreement ORDER BY a.revisionnum DESC) rn
    FROM pluspagreement a
    WHERE ${activeAgreementFilter('a.')}
      AND a.customer IS NOT NULL
  )
  SELECT customer, agreement, startdate, enddate, gb_salesmancode
  FROM ag WHERE rn = 1
`;

// One contact row per customer (pluspcustomer can have several). Only the
// customers the import uses, so the live Maximo database is not asked for the
// whole contact master.
const CUSTOMERS_QUERY = `
  SELECT customer,
    MAX(name) AS name,
    MAX(streetaddress) AS streetaddress,
    MAX(addressline2) AS addressline2,
    MAX(addressline3) AS addressline3,
    MAX(city) AS city,
    MAX(postalcode) AS postalcode,
    MAX(companyphone) AS companyphone,
    MAX(gb_email) AS email
  FROM pluspcustomer
  WHERE customer IN (
    SELECT a.customer FROM pluspagreement a
    WHERE ${activeAgreementFilter('a.')}
  )
  GROUP BY customer
`;

// Per-vehicle agreement lines (latest revision) for ACTIVE GBCR agreements.
const AGREEMENT_LINES_QUERY = `
  WITH ag AS (
    SELECT agreement, customer, status, startdate, enddate, gb_salesmancode,
           billcycle, gb_extperiod, gb_unitrate, gb_rentalamount, gb_depositamount, gb_advbillcount,
           lastbilldate, gb_transportcharges, gb_liquidateddamage, gb_deliveryorderno, gb_customerpono,
           gb_creditnote, gb_gstrate, gb_3ppdinsure, gb_3ppdinsureexcess, gb_owndamageexcess,
           gb_airsideinsurance, gb_collisondamage, gb_personaccidentinsure,
           ROW_NUMBER() OVER (PARTITION BY agreement ORDER BY revisionnum DESC) rn
    FROM pluspagreement
    WHERE ${activeAgreementFilter('')}
  ),
  cv AS (
    SELECT c.canum, c.vehiclenum, c.gb_assetregistrationno, c.gb_unitrate, c.gb_excessamount,
           c.gb_windexcess, c.gb_malayexcess, c.gb_startdate, c.gb_enddate,
           ROW_NUMBER() OVER (PARTITION BY c.canum, c.vehiclenum ORDER BY c.carevisionnum DESC) rn
    FROM gb_cavehicles c WHERE c.siteid = '${TENANT.code}'
  )
  SELECT cv.canum AS agreement, ag.customer AS customer_code, ag.status,
         COALESCE(cv.gb_startdate, ag.startdate) AS startdate,
         COALESCE(cv.gb_enddate, ag.enddate) AS enddate,
         ag.gb_salesmancode AS salesman,
         COALESCE(NULLIF(cv.gb_assetregistrationno, ''), cv.vehiclenum) AS asset_num,
         cv.gb_assetregistrationno AS asset_registration_no,
         ag.billcycle AS bill_cycle, ag.gb_extperiod AS period_of_hire,
         COALESCE(NULLIF(cv.gb_unitrate, 0), ag.gb_unitrate) AS unit_rate,
         ag.gb_rentalamount AS rental_amount, ag.gb_depositamount AS deposit_amount,
         ag.gb_advbillcount AS advance_bill_count, ag.lastbilldate AS last_bill_date,
         ag.gb_transportcharges AS transport_charges, ag.gb_liquidateddamage AS liquidated_damage,
         ag.gb_deliveryorderno AS delivery_order_no, ag.gb_customerpono AS customer_po_no,
         ag.gb_creditnote AS credit_note, ag.gb_gstrate AS gst_rate,
         ag.gb_3ppdinsure AS third_party_damage, ag.gb_3ppdinsureexcess AS third_party_excess,
         COALESCE(cv.gb_excessamount, ag.gb_owndamageexcess) AS own_damage_excess,
         cv.gb_windexcess AS windscreen_excess, cv.gb_malayexcess AS malaysia_excess,
         ag.gb_airsideinsurance AS airside_insurance, ag.gb_collisondamage AS collision_damage,
         ag.gb_personaccidentinsure AS personal_accident_insurance
  FROM cv JOIN ag ON ag.agreement = cv.canum AND ag.rn = 1 WHERE cv.rn = 1
`;

interface AgRow { customer: string; agreement: string; startdate: Date | null; enddate: Date | null; gb_salesmancode: string | null }
interface CustRow { customer: string; name: string | null; streetaddress: string | null; addressline2: string | null; addressline3: string | null; city: string | null; postalcode: string | null; companyphone: string | null; email: string | null }
interface LineRow {
  agreement: string; customer_code: string; status: string | null; startdate: Date | null; enddate: Date | null;
  salesman: string | null; asset_num: string | null; asset_registration_no: string | null;
  bill_cycle: string | null; period_of_hire: number | null; unit_rate: number | null;
  rental_amount: number | null; deposit_amount: number | null; advance_bill_count: number | null;
  last_bill_date: Date | null; transport_charges: string | null; liquidated_damage: number | null;
  delivery_order_no: string | null; customer_po_no: string | null; credit_note: string | null; gst_rate: number | null;
  third_party_damage: number | null; third_party_excess: number | null; own_damage_excess: number | null;
  windscreen_excess: string | number | null; malaysia_excess: string | number | null;
  airside_insurance: string | number | null; collision_damage: string | number | null; personal_accident_insurance: string | number | null;
}

function num(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ''));
  return isNaN(n) ? null : n;
}

export interface CustomersImportResult {
  status: 'OK' | 'ERROR';
  scanned: number;
  created: number;
  updated: number;
  skipped: number;
  agreements: number;
  errors: string[];
}

export async function runCustomersImport(): Promise<CustomersImportResult> {
  const errors: string[] = [];
  try {
    const max = await getMaximoDbPool();
    const [agRes, custRes, lineRes] = await Promise.all([
      max.request().query<AgRow>(AGREEMENTS_QUERY),
      max.request().query<CustRow>(CUSTOMERS_QUERY),
      max.request().query<LineRow>(AGREEMENT_LINES_QUERY),
    ]);

    const custMap = new Map<string, CustRow>();
    for (const c of custRes.recordset) custMap.set(c.customer, c);

    // Aggregate agreements per customer
    const groups = new Map<string, { agreements: Set<string>; start: Date | null; end: Date | null; salesmen: Map<string, number> }>();
    for (const a of agRes.recordset) {
      if (!a.customer) continue;
      let g = groups.get(a.customer);
      if (!g) { g = { agreements: new Set(), start: null, end: null, salesmen: new Map() }; groups.set(a.customer, g); }
      if (a.agreement) g.agreements.add(a.agreement);
      const sd = a.startdate ? new Date(a.startdate) : null;
      const ed = a.enddate ? new Date(a.enddate) : null;
      if (sd && (!g.start || sd < g.start)) g.start = sd;
      if (ed && (!g.end || ed > g.end)) g.end = ed;
      const sm = clean(a.gb_salesmancode);
      if (sm) g.salesmen.set(sm, (g.salesmen.get(sm) ?? 0) + 1);
    }

    const pool = await getPool();
    let created = 0, updated = 0, skipped = 0;

    for (const [code, g] of groups) {
      const c = custMap.get(code);
      const address = [c?.streetaddress, c?.addressline2, c?.addressline3, c?.city, c?.postalcode]
        .map(clean).filter(Boolean).join(', ');
      const topSalesman = [...g.salesmen.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      const agreementsList = [...g.agreements].sort().join(', ');

      try {
        const req = pool.request()
          .input('code', sql.NVarChar(50), trunc(code, 50))
          .input('name', sql.NVarChar(500), trunc(clean(c?.name), 500))
          .input('address', sql.NVarChar(500), trunc(address || null, 500))
          .input('cphone', sql.NVarChar(100), trunc(clean(c?.companyphone), 100))
          .input('email', sql.NVarChar(255), trunc(clean(c?.email), 255))
          .input('count', sql.Int, g.agreements.size)
          .input('start', sql.DateTime2, g.start)
          .input('end', sql.DateTime2, g.end)
          .input('agreements', sql.NVarChar(4000), trunc(agreementsList || null, 4000))
          .input('salesman', sql.NVarChar(100), trunc(topSalesman, 100));

        const upd = await req.query(`
          UPDATE fc_customers SET
            customer_name = @name, address = @address, company_phone = @cphone,
            email = @email, agreement_count = @count, earliest_start = @start,
            latest_end = @end, agreements = @agreements, salesman = @salesman,
            updated_at = GETDATE()
          WHERE customer_code = @code`);

        if (upd.rowsAffected[0] === 0) {
          await req.input('id', sql.NVarChar(100), cuid()).query(`
            INSERT INTO fc_customers (id, customer_code, customer_name, address, company_phone, email,
              agreement_count, earliest_start, latest_end, agreements, salesman)
            VALUES (@id, @code, @name, @address, @cphone, @email, @count, @start, @end, @agreements, @salesman)`);
          created++;
        } else {
          updated++;
        }
      } catch (e) {
        skipped++;
        if (errors.length < 10) errors.push(`${code}: ${(e as Error).message}`);
      }
    }

    // Rebuild fc_agreements (per-vehicle lines) — derived table, clean replace.
    let agreementRows = 0;
    try {
      await pool.request().query('DELETE FROM fc_agreements');
      for (const l of lineRes.recordset) {
        await pool.request()
          .input('id', sql.NVarChar(100), cuid())
          .input('agreement', sql.NVarChar(50), trunc(l.agreement, 50))
          .input('code', sql.NVarChar(50), trunc(l.customer_code, 50))
          .input('name', sql.NVarChar(500), trunc(clean(custMap.get(l.customer_code)?.name), 500))
          .input('status', sql.NVarChar(20), trunc(clean(l.status), 20))
          .input('start', sql.DateTime2, l.startdate ? new Date(l.startdate) : null)
          .input('end', sql.DateTime2, l.enddate ? new Date(l.enddate) : null)
          .input('salesman', sql.NVarChar(100), trunc(clean(l.salesman), 100))
          .input('asset', sql.NVarChar(50), trunc(clean(l.asset_num), 50))
          .input('reg', sql.NVarChar(50), trunc(clean(l.asset_registration_no), 50))
          .input('billcycle', sql.NVarChar(30), trunc(clean(l.bill_cycle), 30))
          .input('period', sql.Int, l.period_of_hire ?? null)
          .input('rate', sql.Float, num(l.unit_rate))
          .input('rental', sql.Float, num(l.rental_amount))
          .input('deposit', sql.Float, num(l.deposit_amount))
          .input('advbill', sql.Int, l.advance_bill_count ?? null)
          .input('lastbill', sql.DateTime2, l.last_bill_date ? new Date(l.last_bill_date) : null)
          .input('transport', sql.NVarChar(200), trunc(clean(l.transport_charges), 200))
          .input('liquidated', sql.Float, num(l.liquidated_damage))
          .input('dono', sql.NVarChar(100), trunc(clean(l.delivery_order_no), 100))
          .input('pono', sql.NVarChar(100), trunc(clean(l.customer_po_no), 100))
          .input('credit', sql.NVarChar(200), trunc(clean(l.credit_note), 200))
          .input('gst', sql.Float, num(l.gst_rate))
          .input('tpd', sql.Float, num(l.third_party_damage))
          .input('tpx', sql.Float, num(l.third_party_excess))
          .input('odx', sql.Float, num(l.own_damage_excess))
          .input('wsx', sql.Decimal(18, 2), num(l.windscreen_excess))
          .input('myx', sql.Decimal(18, 2), num(l.malaysia_excess))
          .input('airside', sql.NVarChar(200), trunc(clean(l.airside_insurance), 200))
          .input('collision', sql.NVarChar(200), trunc(clean(l.collision_damage), 200))
          .input('pai', sql.NVarChar(200), trunc(clean(l.personal_accident_insurance), 200))
          .query(`INSERT INTO fc_agreements
            (id, agreement, customer_code, customer_name, status, startdate, enddate, salesman,
             asset_num, asset_registration_no, bill_cycle, period_of_hire, unit_rate, rental_amount,
             deposit_amount, advance_bill_count, last_bill_date, transport_charges, liquidated_damage,
             delivery_order_no, customer_po_no, credit_note, gst_rate, third_party_damage, third_party_excess,
             own_damage_excess, windscreen_excess, malaysia_excess, airside_insurance, collision_damage,
             personal_accident_insurance, created_at)
            VALUES (@id, @agreement, @code, @name, @status, @start, @end, @salesman,
             @asset, @reg, @billcycle, @period, @rate, @rental, @deposit, @advbill, @lastbill, @transport, @liquidated,
             @dono, @pono, @credit, @gst, @tpd, @tpx, @odx, @wsx, @myx, @airside, @collision, @pai, GETDATE())`);
        agreementRows++;
      }
    } catch (e) {
      if (errors.length < 10) errors.push(`agreements: ${(e as Error).message}`);
    }

    return { status: 'OK', scanned: groups.size, created, updated, skipped, agreements: agreementRows, errors };
  } catch (e) {
    console.error('[customers-import] failed:', (e as Error).message);
    return { status: 'ERROR', scanned: 0, created: 0, updated: 0, skipped: 0, agreements: 0, errors: [(e as Error).message] };
  }
}
