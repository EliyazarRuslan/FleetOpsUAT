import { agreementColumnsReady } from '@/server/detailing/agreementColumns';
// DB reads behind the condition prefill — one query per concern (job, fleet,
// agreements), all on the read pool. Readings come from listLatestReadings.
import { sql } from '@/lib/db';
import { plateKey, type AgreementInfo, type FleetInfo, type PrefillJob } from './prefill';
import { hasVehicleConditionSchema } from './schema';

type Pool = { request: () => sql.Request };

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

export async function loadPrefillJob(pool: Pool, jobId: string): Promise<(PrefillJob & { agreementNo: string | null }) | null> {
  const res = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<Record<string, unknown>>(`
      SELECT TOP 1 j.vehicle_number, j.vehicle_model, j.replacement_vehicle,
             j.replacement_vehicle_model, j.user_email${await agreementColumnsReady() ? ', j.agreement_no' : ''}
      FROM fc_detailing_jobs j WHERE j.id = @id
    `);
  const r = res.recordset[0];
  if (!r) return null;
  return {
    agreementNo: str(r.agreement_no),
    vehicleNumber: str(r.vehicle_number),
    vehicleModel: str(r.vehicle_model),
    replacementVehicle: str(r.replacement_vehicle),
    replacementVehicleModel: str(r.replacement_vehicle_model),
    userEmail: str(r.user_email),
  };
}

/**
 * sectionKey → the plate each SIGNED (locked) stage of a voucher was saved
 * with. Empty before the condition schema exists, or when nothing is signed.
 */
export async function loadSignedStagePlates(pool: Pool, voucherId: number): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!(await hasVehicleConditionSchema(pool))) return out;
  const res = await pool
    .request()
    .input('voucher_id', sql.Int, voucherId)
    .query<Record<string, unknown>>(`
      SELECT c.section_key, c.vehicle_number
      FROM fc_vehicle_conditions c
      WHERE c.voucher_id = @voucher_id AND c.locked_at IS NOT NULL
    `);
  for (const r of res.recordset) {
    const section = str(r.section_key);
    const plate = str(r.vehicle_number);
    if (section && plate) out.set(section, plate);
  }
  return out;
}

/** Bind up to a handful of plates as @p0..@pN (values parameterised; names are ours). */
function bindPlates(req: sql.Request, plates: readonly string[]): string {
  plates.forEach((p, i) => req.input(`p${i}`, sql.NVarChar(50), p));
  return plates.map((_, i) => `@p${i}`).join(', ');
}

/** fc_fleet_listing is keyed by plate (id = vehicle_no), so one row per plate. */
export async function loadFleetInfo(pool: Pool, plates: readonly string[]): Promise<Map<string, FleetInfo>> {
  const out = new Map<string, FleetInfo>();
  if (plates.length === 0) return out;
  const req = pool.request();
  const list = bindPlates(req, plates);
  const res = await req.query<Record<string, unknown>>(`
    SELECT fl.vehicle_no, fl.vehicle_type, fl.model
    FROM fc_fleet_listing fl WHERE fl.vehicle_no IN (${list})
  `);
  for (const r of res.recordset) out.set(plateKey(r.vehicle_no as string), { vehicleType: str(r.vehicle_type), model: str(r.model) });
  return out;
}

/** Latest ACTIVE agreement per plate (asset_num or registration no) + its customer's email. */
export async function loadAgreements(pool: Pool, plates: readonly string[]): Promise<Map<string, AgreementInfo>> {
  const out = new Map<string, AgreementInfo>();
  if (plates.length === 0) return out;
  const req = pool.request();
  const list = bindPlates(req, plates);
  // Two index seeks (asset_num, then registration no) instead of an OR join;
  // UNION (not ALL) drops the row an agreement matches on both columns.
  const res = await req.query<Record<string, unknown>>(`
    WITH hits AS (
      SELECT a.asset_num AS plate, a.agreement, a.customer_code, a.enddate, a.startdate
      FROM fc_agreements a WHERE a.status = 'ACTIVE' AND a.asset_num IN (${list})
      UNION
      SELECT a.asset_registration_no AS plate, a.agreement, a.customer_code, a.enddate, a.startdate
      FROM fc_agreements a WHERE a.status = 'ACTIVE' AND a.asset_registration_no IN (${list})
    )
    SELECT plate, agreement, customer_email FROM (
      SELECT h.plate, h.agreement, c.email AS customer_email,
             ROW_NUMBER() OVER (PARTITION BY h.plate ORDER BY h.enddate DESC, h.startdate DESC, h.agreement DESC) AS rn
      FROM hits h
      LEFT JOIN fc_customers c ON c.customer_code = h.customer_code
    ) x WHERE x.rn = 1
  `);
  for (const r of res.recordset) {
    out.set(plateKey(r.plate as string), { agreementNo: str(r.agreement), customerEmail: str(r.customer_email) });
  }
  return out;
}

/** Customer name on the latest ACTIVE agreement per plate — the hirer when the job names none. */
export async function loadAgreementCustomers(pool: Pool, plates: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (plates.length === 0) return out;
  const req = pool.request();
  const list = bindPlates(req, plates);
  const res = await req.query<Record<string, unknown>>(`
    WITH hits AS (
      SELECT a.asset_num AS plate, a.agreement, a.customer_name, a.enddate, a.startdate
      FROM fc_agreements a WHERE a.status = 'ACTIVE' AND a.asset_num IN (${list})
      UNION
      SELECT a.asset_registration_no AS plate, a.agreement, a.customer_name, a.enddate, a.startdate
      FROM fc_agreements a WHERE a.status = 'ACTIVE' AND a.asset_registration_no IN (${list})
    )
    SELECT plate, customer_name FROM (
      SELECT h.plate, h.customer_name,
             ROW_NUMBER() OVER (PARTITION BY h.plate ORDER BY h.enddate DESC, h.startdate DESC, h.agreement DESC) AS rn
      FROM hits h
    ) x WHERE x.rn = 1
  `);
  for (const r of res.recordset) {
    const name = str(r.customer_name);
    if (name) out.set(plateKey(r.plate as string), name);
  }
  return out;
}
