// DB reads behind the condition prefill — one query per concern (job, fleet,
// agreements), all on the read pool. Readings come from listLatestReadings.
import { sql } from '@/lib/db';
import { plateKey, type AgreementInfo, type FleetInfo, type PrefillJob } from './prefill';

type Pool = { request: () => sql.Request };

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

export async function loadPrefillJob(pool: Pool, jobId: string): Promise<PrefillJob | null> {
  const res = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<Record<string, unknown>>(`
      SELECT TOP 1 j.vehicle_number, j.vehicle_model, j.replacement_vehicle,
             j.replacement_vehicle_model, j.user_email
      FROM fc_detailing_jobs j WHERE j.id = @id
    `);
  const r = res.recordset[0];
  if (!r) return null;
  return {
    vehicleNumber: str(r.vehicle_number),
    vehicleModel: str(r.vehicle_model),
    replacementVehicle: str(r.replacement_vehicle),
    replacementVehicleModel: str(r.replacement_vehicle_model),
    userEmail: str(r.user_email),
  };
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
  const values = plates.map((_, i) => `(@p${i})`).join(', ');
  bindPlates(req, plates);
  const res = await req.query<Record<string, unknown>>(`
    SELECT plate, agreement, customer_email FROM (
      SELECT p.plate, a.agreement, c.email AS customer_email,
             ROW_NUMBER() OVER (PARTITION BY p.plate ORDER BY a.enddate DESC, a.startdate DESC) AS rn
      FROM (VALUES ${values}) AS p(plate)
      JOIN fc_agreements a ON (a.asset_num = p.plate OR a.asset_registration_no = p.plate) AND a.status = 'ACTIVE'
      LEFT JOIN fc_customers c ON c.customer_code = a.customer_code
    ) x WHERE x.rn = 1
  `);
  for (const r of res.recordset) {
    out.set(plateKey(r.plate as string), { agreementNo: str(r.agreement), customerEmail: str(r.customer_email) });
  }
  return out;
}
