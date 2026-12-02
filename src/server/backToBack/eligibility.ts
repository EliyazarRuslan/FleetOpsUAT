// Which vehicle B the CCR may collect instead of A on a Back-To-Back
// (context 2026-12-02, "Eligibility"). B must be:
//   - the same customer as R: R's ACTIVE fc_agreements row gives the
//     customer_code and B needs an ACTIVE agreement for that code; only when
//     R has no ACTIVE agreement row, fc_fleet_listing.customer_name (exact,
//     trimmed, case-insensitive; IDLE = not leased) is the fallback
//   - on a lease that covers today (SGT calendar day)
//   - not R, not A
//   - not a replacement car (any fc_replacement_pool row, an open
//     fc_replacement_events cover, or a Replacement availability status)
//   - not busy: on an open job (as vehicle or replacement), in open custody,
//     or on an open breakdown case
//   - not on another customer's ACTIVE agreement covering today (a different
//     customer's vehicle is never listed, whatever the fleet listing says)
// The SQL returns the customer's vehicles with one flag per rule; the rules
// are applied here so they read (and test) in one place. Two queries, every
// value bound. Read pool by default; the confirm passes its transaction so
// the same check runs inside it.
import { getReadPool, sql } from '@/lib/db';
import { BACK_TO_BACK_LIMITS as L } from '@/lib/backToBack/types';
import { singaporeToday } from '@/lib/maintenance/rules';
import type { BackToBackExecutor } from './ledger';

export interface EligibleVehicle {
  /** Matching key: upper-case, spaces removed (compare with normalizePlate). */
  plate: string;
  /** The plate as the source row stores it (trimmed) — what Back-To-Back writes. */
  storedPlate: string;
  model: string | null;
  agreementNo: string | null;
}

export type EligibilitySource = 'agreements' | 'fleet-listing' | 'none';

export interface BackToBackEligibility {
  /** R's customer code (agreements path); null on the fallback or with no customer. */
  customerCode: string | null;
  /** Who A stays with — the job's company, else the customer's name. */
  company: string;
  vehicles: EligibleVehicle[];
  source: EligibilitySource;
}

/** Plates are stored as typed: compare upper-case with spaces removed, on both sides. */
export const normalizePlate = (plate: string | null | undefined): string =>
  (plate ?? '').replace(/\s+/g, '').toUpperCase();

/** SQL twin of normalizePlate. `col` is a constant identifier, never input. */
const norm = (col: string): string => `UPPER(REPLACE(${col}, ' ', ''))`;

const OPEN_JOB_EXCLUDED = `('COMPLETED', 'CANCELLED', 'FAILED')`;
const CLOSED_BREAKDOWN = `('RESOLVED', 'CANCELLED', 'CLOSED')`;

/** An ACTIVE agreement row whose term covers @today. */
const AGREEMENT_COVERS_TODAY = (alias: string) => `${alias}.status = 'ACTIVE'
  AND (${alias}.startdate IS NULL OR CAST(${alias}.startdate AS date) <= @today)
  AND (${alias}.enddate IS NULL OR CAST(${alias}.enddate AS date) >= @today)`;

/** fc_fleet_listing contract dates are NVARCHAR ISO text; blank / unreadable = no bound. */
const fleetDate = (col: string): string => `TRY_CONVERT(date, LEFT(LTRIM(${col}), 10), 23)`;

// ── Query 1: the source job and R's customer ────────────────────────────────

const JOB_SQL = `
  SELECT TOP 1 j.vehicle_number, j.replacement_vehicle, j.company,
    ag.customer_code AS ag_customer_code, ag.customer_name AS ag_customer_name,
    rfl.customer_name AS fl_customer_name
  FROM fc_detailing_jobs j
  OUTER APPLY (
    SELECT TOP 1 a.customer_code, a.customer_name
    FROM fc_agreements a
    WHERE a.status = 'ACTIVE'
      AND (${norm('a.asset_num')} = ${norm('j.vehicle_number')}
        OR ${norm('a.asset_registration_no')} = ${norm('j.vehicle_number')})
    ORDER BY
      CASE WHEN (a.startdate IS NULL OR CAST(a.startdate AS date) <= @today)
             AND (a.enddate IS NULL OR CAST(a.enddate AS date) >= @today) THEN 0 ELSE 1 END,
      a.enddate DESC, a.startdate DESC, a.agreement DESC
  ) ag
  OUTER APPLY (
    SELECT TOP 1 f.customer_name FROM fc_fleet_listing f
    WHERE ${norm('f.vehicle_no')} = ${norm('j.vehicle_number')}
  ) rfl
  WHERE j.id = @jobId`;

interface JobRow {
  vehicle_number: string | null;
  replacement_vehicle: string | null;
  company: string | null;
  ag_customer_code: string | null;
  ag_customer_name: string | null;
  fl_customer_name: string | null;
}

// ── Query 2: the customer's vehicles, one flag per rule ─────────────────────

/** Flags over a candidate CTE `c(plate, …)`. Plate literals are never interpolated. */
const FLAGS = (otherCustomer: string) => `
  CASE WHEN EXISTS (
    SELECT 1 FROM fc_replacement_pool rp WHERE ${norm('rp.vehicle')} = c.plate
  ) OR EXISTS (
    SELECT 1 FROM fc_replacement_events e
    WHERE e.released_at IS NULL AND ${norm('e.covering_vehicle')} = c.plate
  ) OR EXISTS (
    SELECT 1 FROM fc_vehicle_availability va
    WHERE ${norm('va.vehicle_no')} = c.plate
      AND (LTRIM(va.status) LIKE 'Replacement%' OR LTRIM(va.status) LIKE 'Reserved%Replacement%'
        OR LTRIM(RTRIM(va.status)) = 'LT Standby')
  ) THEN 1 ELSE 0 END AS is_replacement,
  CASE WHEN EXISTS (
    SELECT 1 FROM fc_detailing_jobs j
    WHERE (j.status IS NULL OR j.status NOT IN ${OPEN_JOB_EXCLUDED})
      AND (${norm('j.vehicle_number')} = c.plate OR ${norm('j.replacement_vehicle')} = c.plate)
  ) THEN 1 ELSE 0 END AS on_open_job,
  CASE WHEN EXISTS (
    SELECT 1 FROM fc_vehicle_custody vc
    WHERE vc.in_at IS NULL AND ${norm('vc.vehicle_no')} = c.plate
  ) THEN 1 ELSE 0 END AS in_custody,
  CASE WHEN EXISTS (
    SELECT 1 FROM breakdown_cases bc
    INNER JOIN vehicles bv ON bv.id = bc.vehicle_id
    WHERE bc.resolved_at IS NULL AND ISNULL(bc.status, '') NOT IN ${CLOSED_BREAKDOWN}
      AND ${norm('bv.vehicle_number')} = c.plate
  ) THEN 1 ELSE 0 END AS open_breakdown,
  CASE WHEN EXISTS (
    SELECT 1 FROM fc_agreements o
    WHERE ${AGREEMENT_COVERS_TODAY('o')}
      AND (${norm('o.asset_num')} = c.plate OR ${norm('o.asset_registration_no')} = c.plate)
      AND ${otherCustomer}
  ) THEN 1 ELSE 0 END AS other_customer`;

const MODEL_APPLY = `
  OUTER APPLY (SELECT TOP 1 f.model FROM fc_fleet_listing f WHERE ${norm('f.vehicle_no')} = c.plate) fm
  OUTER APPLY (SELECT TOP 1 v.model FROM vehicles v WHERE ${norm('v.vehicle_number')} = c.plate) vm`;

/** The customer's ACTIVE agreements (asset_num is the plate, registration no the alias). */
const AGREEMENT_CANDIDATES_SQL = `
  WITH c AS (
    SELECT
      ${norm("COALESCE(NULLIF(LTRIM(RTRIM(a.asset_num)), ''), a.asset_registration_no)")} AS plate,
      LTRIM(RTRIM(COALESCE(NULLIF(LTRIM(RTRIM(a.asset_num)), ''), a.asset_registration_no))) AS stored_plate,
      ${norm("ISNULL(a.asset_registration_no, '')")} AS reg_plate,
      a.agreement, a.customer_code AS customer_key, a.enddate, a.startdate,
      CASE WHEN (a.startdate IS NULL OR CAST(a.startdate AS date) <= @today)
             AND (a.enddate IS NULL OR CAST(a.enddate AS date) >= @today) THEN 1 ELSE 0 END AS lease_active
    FROM fc_agreements a
    WHERE a.customer_code = @code AND a.status = 'ACTIVE'
  )
  SELECT c.plate, c.stored_plate, c.reg_plate, c.agreement, c.customer_key, c.lease_active,
    COALESCE(fm.model, vm.model) AS model,
    ${FLAGS("ISNULL(o.customer_code, '') <> @code")}
  FROM c
  ${MODEL_APPLY}
  WHERE c.plate <> '' AND c.plate NOT IN (@r, @a) AND (c.reg_plate = '' OR c.reg_plate NOT IN (@r, @a))
  ORDER BY c.plate, c.lease_active DESC, c.enddate DESC, c.startdate DESC, c.agreement DESC`;

/** Fleet listing rows under R's customer name (only when R has no ACTIVE agreement). */
const FLEET_CANDIDATES_SQL = `
  WITH c AS (
    SELECT ${norm('fl.vehicle_no')} AS plate, LTRIM(RTRIM(fl.vehicle_no)) AS stored_plate,
      ${norm('fl.vehicle_no')} AS reg_plate,
      CAST(NULL AS NVARCHAR(50)) AS agreement,
      UPPER(LTRIM(RTRIM(fl.customer_name))) AS customer_key,
      CASE WHEN (${fleetDate('fl.contract_start_date')} IS NULL OR ${fleetDate('fl.contract_start_date')} <= @today)
             AND (${fleetDate('fl.contract_end_date')} IS NULL OR ${fleetDate('fl.contract_end_date')} >= @today)
           THEN 1 ELSE 0 END AS lease_active
    FROM fc_fleet_listing fl
    WHERE UPPER(LTRIM(RTRIM(fl.customer_name))) = @custName
  )
  SELECT c.plate, c.stored_plate, c.reg_plate, c.agreement, c.customer_key, c.lease_active,
    COALESCE(fm.model, vm.model) AS model,
    ${FLAGS("UPPER(LTRIM(RTRIM(ISNULL(o.customer_name, '')))) <> @custName")}
  FROM c
  ${MODEL_APPLY}
  WHERE c.plate <> '' AND c.plate NOT IN (@r, @a)
  ORDER BY c.plate`;

interface CandidateRow {
  plate: string | null;
  stored_plate?: string | null;
  reg_plate: string | null;
  agreement: string | null;
  model: string | null;
  customer_key: string | null;
  lease_active: number | boolean | null;
  other_customer: number | boolean | null;
  is_replacement: number | boolean | null;
  on_open_job: number | boolean | null;
  in_custody: number | boolean | null;
  open_breakdown: number | boolean | null;
}

// ── Rules ────────────────────────────────────────────────────────────────────

const flag = (v: number | boolean | null | undefined): boolean => Number(v) === 1;
const trimmed = (v: string | null | undefined): string => (v ?? '').trim();
const orNull = (v: string | null | undefined): string | null => trimmed(v) || null;

/** Fleet listing customer key: trimmed, upper-case; IDLE or blank = not leased. */
const fleetCustomerKey = (name: string | null | undefined): string | null => {
  const key = trimmed(name).toUpperCase();
  return key && key !== 'IDLE' ? key : null;
};

/** Every rule a listed vehicle must pass (the SQL narrows; this decides). */
function isFree(row: CandidateRow, customerKey: string, excluded: ReadonlySet<string>): boolean {
  const plate = normalizePlate(row.plate);
  if (!plate || excluded.has(plate) || excluded.has(normalizePlate(row.reg_plate))) return false;
  if (trimmed(row.customer_key).toUpperCase() !== customerKey.toUpperCase()) return false;
  if (!flag(row.lease_active) || flag(row.other_customer)) return false;
  if (flag(row.is_replacement)) return false;
  return !flag(row.on_open_job) && !flag(row.in_custody) && !flag(row.open_breakdown);
}

function pickVehicles(rows: CandidateRow[], customerKey: string, excluded: ReadonlySet<string>): EligibleVehicle[] {
  const seen = new Set<string>();
  const out: EligibleVehicle[] = [];
  for (const row of rows) {
    if (!isFree(row, customerKey, excluded)) continue;
    const plate = normalizePlate(row.plate);
    if (seen.has(plate)) continue;
    seen.add(plate);
    out.push({ plate, storedPlate: trimmed(row.stored_plate) || plate, model: orNull(row.model), agreementNo: orNull(row.agreement) });
  }
  return out;
}

const NONE = (company: string): BackToBackEligibility => ({ customerCode: null, company, vehicles: [], source: 'none' });

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Vehicles the CCR may collect as B on this job's Back-To-Back. Empty (source
 * 'none') for an unknown job or a customer that cannot be identified.
 */
export async function eligibleBackToBackVehicles(
  jobId: string,
  exec?: BackToBackExecutor,
): Promise<BackToBackEligibility> {
  const id = jobId.trim();
  if (!id || id.length > L.jobId) return NONE('');
  const source: BackToBackExecutor = exec ?? (await getReadPool());
  const today = singaporeToday();

  const jobRes = await source.request()
    .input('jobId', sql.NVarChar(L.jobId), id)
    .input('today', sql.Date, today)
    .query<JobRow>(JOB_SQL);
  const job = jobRes.recordset[0];
  if (!job) return NONE('');

  const r = normalizePlate(job.vehicle_number);
  const a = normalizePlate(job.replacement_vehicle);
  const agreementCode = orNull(job.ag_customer_code);
  const fleetKey = agreementCode ? null : fleetCustomerKey(job.fl_customer_name);
  const company = trimmed(job.company)
    || (agreementCode ? trimmed(job.ag_customer_name) : trimmed(fleetKey ? job.fl_customer_name : ''));
  if (!r || (!agreementCode && !fleetKey)) return NONE(company);

  const req = source.request()
    .input('today', sql.Date, today)
    .input('r', sql.NVarChar(50), r)
    .input('a', sql.NVarChar(50), a);
  const candidates = agreementCode
    ? await req.input('code', sql.NVarChar(L.customerCode), agreementCode).query<CandidateRow>(AGREEMENT_CANDIDATES_SQL)
    : await req.input('custName', sql.NVarChar(L.company), fleetKey).query<CandidateRow>(FLEET_CANDIDATES_SQL);

  const excluded = new Set([r, a].filter(Boolean));
  const customerKey = agreementCode ?? (fleetKey as string);
  return {
    customerCode: agreementCode,
    company,
    vehicles: pickVehicles(candidates.recordset, customerKey, excluded),
    source: agreementCode ? 'agreements' : 'fleet-listing',
  };
}

/**
 * Whether `plate` is an eligible B for the job right now — the same query as
 * the list. Pass the confirm transaction to re-check inside it.
 */
export async function isEligibleBackToBackVehicle(
  jobId: string,
  plate: string,
  exec?: BackToBackExecutor,
): Promise<boolean> {
  const wanted = normalizePlate(plate);
  if (!wanted || wanted.length > L.plate) return false;
  const { vehicles } = await eligibleBackToBackVehicles(jobId, exec);
  return vehicles.some((v) => v.plate === wanted);
}
