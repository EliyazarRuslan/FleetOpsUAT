/**
 * Import accident cases from scripts/data/accident-cases-seed.json
 * (parsed from the "CCE fleet Listing" workbook — Accident Backlog +
 * Accident Repair Done sheets, group bands mapped to sections).
 *
 * Writes into the EXISTING fc_accident_cases table (shared with the Fleet
 * Accidents tab / Workshop sync / Repair Completed module). Idempotent:
 * keyed on (mx_accident_no, vehicle_number) — existing rows are skipped so
 * re-runs never clobber in-app edits.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/import-accident-cases.ts
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sql from 'mssql';

interface SeedCase {
  register: string;
  bucket: string;
  mxAccidentNo: string | null;
  orderId: string | null;
  vehicleNo: string | null;
  dateOfAccident: string | null;
  reportingDate: string | null;
  cce: string | null;
  claimType: string | null;
  description: string | null;
  excessBilled: string | null;
  cxInvoiceNo: string | null;
  undertakingLetter: string | null;
  repairRemarks: string | null;
  actionFollowUp: string | null;
  remarks: string | null;
  workshop: string | null;
  estReadyDate: string | null;
  dateInWs: string | null;
  dateReturn: string | null;
  tpInsurance: string | null;
  userDriver: string | null;
  customer: string | null;
  vehicleModel: string | null;
  sale: string | null;
  mxStatus: string | null;
}

/** Workbook band → fc_accident_cases.section (legacy values kept verbatim). */
const BUCKET_TO_SECTION: Record<string, string> = {
  ARRANGING: 'Active Backlog',
  AETOS_PENDING: 'AETOS (PENDING FOR ARRANGEMENT)',
  CERTIS_PENDING: 'CERTIS (PENDING FOR ARRANGEMENT)',
  NEXT_SERVICING: 'PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771',
  PENDING_BILLING: 'REPAIR DONE PENDING FOR BILLING',
  CLOSE_RENTAL: '- TO CHECK / BILL UPON CLOSE RENTAL -',
  REPUDIATE: 'Repudiate Case TO CHECK / BILL UPON CLOSE RENTAL -',
  GENERAL: 'Repair Completed',
  WINDSCREEN: 'WindScreen Claim',
  CLAIMING_TP: 'Claiming TP',
  TO_CLOSE_MX: 'Case done and To Close MX',
  MX_CLOSED: 'Case done and MX Closed',
};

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

const cut = (v: string | null, max: number) => (v == null ? null : v.slice(0, max));

async function run() {
  const seedPath = path.join(__dirname, 'data', 'accident-cases-seed.json');
  const cases: SeedCase[] = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  let inserted = 0;
  let skipped = 0;
  for (const c of cases) {
    if (!c.vehicleNo) { skipped++; continue; }
    const section = BUCKET_TO_SECTION[c.bucket];
    if (!section) { skipped++; continue; }

    const exists = await pool.request()
      .input('mx', sql.NVarChar(50), c.mxAccidentNo)
      .input('veh', sql.VarChar(50), c.vehicleNo)
      .query(`
        SELECT TOP 1 id FROM fc_accident_cases
        WHERE vehicle_number = @veh
          AND ((@mx IS NULL AND mx_accident_no IS NULL) OR mx_accident_no = @mx)
      `);
    if (exists.recordset.length > 0) { skipped++; continue; }

    // Same id shape + vehicle_id lookup as POST /api/fleet/accidents.
    const id = `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
    const veh = await pool.request()
      .input('vn', sql.VarChar(50), c.vehicleNo)
      .query('SELECT id FROM vehicles WHERE vehicle_number = @vn');
    const vehicleId = (veh.recordset[0] as { id: string } | undefined)?.id ?? null;

    // Repair-done sections carry the repair_done_at stamp so the automation
    // trail reads correctly for imported history.
    const repairDone = ['REPAIR DONE PENDING FOR BILLING', 'Repair Completed', 'WindScreen Claim', 'Claiming TP', 'Case done and To Close MX', 'Case done and MX Closed'].includes(section);
    const mxClosed = section === 'Case done and MX Closed';

    await pool.request()
      .input('id', sql.VarChar(100), id)
      .input('vid', sql.VarChar(100), vehicleId)
      .input('veh', sql.VarChar(50), c.vehicleNo)
      .input('section', sql.NVarChar(200), section)
      .input('mx', sql.NVarChar(50), cut(c.mxAccidentNo, 50))
      .input('order_id', sql.NVarChar(100), cut(c.orderId, 100))
      .input('doa', sql.NVarChar(100), cut(c.dateOfAccident, 100))
      .input('rep', sql.NVarChar(100), cut(c.reportingDate, 100))
      .input('cce', sql.NVarChar(100), cut(c.cce, 100))
      .input('claim', sql.NVarChar(20), cut(c.claimType, 20))
      .input('descr', sql.NVarChar(2000), cut(c.description, 2000))
      .input('excess', sql.NVarChar(200), cut(c.excessBilled, 200))
      .input('inv', sql.NVarChar(200), cut(c.cxInvoiceNo, 200))
      .input('ul', sql.NVarChar(500), cut(c.undertakingLetter, 500))
      .input('rr', sql.NVarChar(1000), cut(c.repairRemarks, 1000))
      .input('afu', sql.NVarChar(500), cut(c.actionFollowUp, 500))
      .input('remarks', sql.NVarChar(1000), cut(c.remarks, 1000))
      .input('ws', sql.NVarChar(255), cut(c.workshop, 255))
      .input('est', sql.DateTime2, c.estReadyDate)
      .input('inws', sql.DateTime2, c.dateInWs)
      .input('inws_raw', sql.NVarChar(100), cut(c.dateInWs, 100))
      .input('ret', sql.DateTime2, c.dateReturn)
      .input('ret_raw', sql.NVarChar(100), cut(c.dateReturn, 100))
      .input('tp', sql.NVarChar(500), cut(c.tpInsurance, 500))
      .input('driver', sql.NVarChar(255), cut(c.userDriver, 255))
      .input('cust', sql.NVarChar(500), cut(c.customer, 500))
      .input('vtype', sql.NVarChar(50), c.vehicleModel === c.vehicleNo ? null : cut(c.vehicleModel, 50))
      .input('sale', sql.NVarChar(100), cut(c.sale, 100))
      .input('mxs', sql.NVarChar(50), cut(c.mxStatus, 50))
      .input('rdone', sql.Bit, repairDone ? 1 : 0)
      .input('mxc', sql.Bit, mxClosed ? 1 : 0)
      .query(`
        INSERT INTO fc_accident_cases (
          id, vehicle_id, vehicle_number, section, mx_accident_no, order_id,
          date_of_accident, reporting_date, cce, claim_type, description,
          excess_amount, cx_invoice_no, undertaking_letter, repair_remarks,
          action_follow_up, remarks, workshop, est_ready_date,
          date_in_workshop, date_in_ws_raw, date_return, date_return_raw,
          tp_insurance, driver_user, current_customer, vehicle_type, sale,
          mx_status, repair_done_at, mx_closed_at
        ) VALUES (
          @id, @vid, @veh, @section, @mx, @order_id,
          @doa, @rep, @cce, @claim, @descr,
          @excess, @inv, @ul, @rr,
          @afu, @remarks, @ws, @est,
          @inws, @inws_raw, @ret, @ret_raw,
          @tp, @driver, @cust, @vtype, @sale,
          @mxs,
          CASE WHEN @rdone = 1 THEN SYSUTCDATETIME() ELSE NULL END,
          CASE WHEN @mxc = 1 THEN SYSUTCDATETIME() ELSE NULL END
        )
      `);
    inserted++;
  }

  console.log(`Accident cases import done: ${inserted} inserted, ${skipped} skipped (existing or no plate).`);
  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
