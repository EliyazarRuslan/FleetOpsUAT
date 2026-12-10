/**
 * Sign gates, server side — the Submit backstop. The phone blocks Submit until
 * the job voucher's stages are signed; a queued (offline) or stale submit is
 * checked here too, with the same rules (`signGate('submit', …)`) and the
 * same job facts the phone builds (`jobFactsOf` over the same DetailingCard).
 *
 * Only with job marking AND vehicle condition on. The voucher's own form
 * (`formKindOf`) decides the stages, as on the phone. Never blocks a breakdown
 * form (incl. a recovery this report marks Fixed on site / Outsourced) or a
 * completed job. A job with NO voucher yet is refused with every required
 * stage missing (controller ruling: the phone prepares the voucher ahead only
 * once the vehicle class is known, so "no voucher" is no way around signing) —
 * unless the job's OTHER recovery form already holds the work (signed, or
 * damage marked: the same rule `ensureJobVoucher` refuses a switch on), so
 * this form can never be made and the work is on that one (no deadlock).
 * A stage is signed when its section's required signatures are all on the
 * voucher, or the section is locked. Reads on the read pool. Any failure to read is logged and lets the
 * submit through (fail open): the phone gate already ran, and a stranded
 * report is worse than a late signature.
 */
import { getReadPool, sql } from '@/lib/db';
import { jobMarkingEnabled } from '@/lib/jobMarking/flag';
import { formKindOf, jobFormKind, jobStages, visitRentalLegs, voucherTypesOf, type JobFormKind } from '@/lib/jobMarking/jobVoucher';
import type { RentalLeg } from '@/lib/vehicleVouchers/rentalLegs';
import { signGate, type StageSignState } from '@/lib/jobMarking/signGates';
import { B_JOB_STAGE_KEY, withBJobStage, withWaivedStages, type BackToBackLinks } from '@/lib/backToBack/signRules';
import type { DetailingCard } from '@/lib/mobile/types';
import type { VehicleOutcomeCode } from '@/lib/recoveries/vehicleOutcome';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { completedSignatureSections } from '@/lib/vehicleVouchers/sectionLocks';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import { jobFactsOf } from '@/app/m/(app)/assignments/detailing/_components/condition/jobFacts';
import { deriveVisitFlags } from '@/app/m/(app)/assignments/detailing/_lib/detailingFormFlags';
import { CUSTODY_APPLY, DETAILING_COLUMNS, mapDetailingRow, VEHICLE_FLEET_JOIN } from '@/server/mobile/detailingCard';
import { findTemplate, mapRow, type VoucherRow } from '@/server/vehicleVoucherForms/voucherRows';
import { loadBackToBackLinks } from '@/server/backToBack/signLinks';
import { findJobVoucher } from './ensureJobVoucher';

export interface SubmitCaller {
  email: string;
  fullName: string | null;
}

export type SubmitSignatureCheck =
  | { ok: true }
  | { ok: false; reason: string; missing: string[] };

const PASS: SubmitSignatureCheck = { ok: true };

/** The job as the caller's phone sees it (same query and mapper as the assignments feed). */
async function loadCard(jobId: string, caller: SubmitCaller): Promise<DetailingCard | null> {
  const pool = await getReadPool();
  const result = await pool.request()
    .input('jobId', sql.NVarChar(100), jobId)
    .query<Record<string, unknown>>(
      `SELECT TOP 1 ${DETAILING_COLUMNS}
       FROM fc_detailing_jobs j
       LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = j.replacement_vehicle
         ${VEHICLE_FLEET_JOIN}
       ${CUSTODY_APPLY}
       WHERE j.id = @jobId`,
    );
  const row = result.recordset[0];
  return row ? mapDetailingRow(row, caller.fullName, caller.email) : null;
}

interface JobVoucher {
  form: VehicleVoucherForm;
  /** The voucher's own form kind (as the phone gates it), else the kind it was looked up by. */
  kind: JobFormKind;
}

/**
 * The job's voucher — the same one the phone marks (findJobVoucher by the
 * job's kind) — with its signatures and locks, and the kind of form it is on.
 */
async function loadVoucher(jobId: string, jobKind: JobFormKind, leg?: RentalLeg): Promise<JobVoucher | null> {
  const ref = leg ? await findJobVoucher(jobId, jobKind, leg) : await findJobVoucher(jobId, jobKind);
  if (!ref) return null;
  return readVoucher(ref.id, ref.voucherType, jobKind);
}

async function readVoucher(id: number, voucherType: string, jobKind: JobFormKind): Promise<JobVoucher | null> {
  const pool = await getReadPool();
  const result = await pool.request()
    .input('id', sql.Int, id)
    .query<VoucherRow>('SELECT v.* FROM fc_vehicle_voucher_forms v WHERE v.id = @id');
  const row = result.recordset[0];
  return row ? { form: mapRow(row), kind: formKindOf(voucherType) ?? jobKind } : null;
}

/** The form a recovery switches away from (as `ensureJobVoucher`): an exchange job's partner is the Service Breakdown Form. */
const PARTNER: Partial<Record<JobFormKind, JobFormKind>> = { exchange: 'breakdown' };

type PartnerRow = { status: string; signatures: string | null; has_work: number | boolean | null };

/** Any signature on it (unreadable counts as signed — the same reading as `ensureJobVoucher`). */
function hasSignatures(text: string | null): boolean {
  if (!text) return false;
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return true;
  }
}

/**
 * The job's other recovery form is live and holds work (signed, signatures on
 * it, or damage marked) — the switch to `kind` is refused (OTHER_FORM_SIGNED),
 * so no voucher of `kind` can be made.
 */
async function partnerHoldsWork(jobId: string, kind: JobFormKind): Promise<boolean> {
  const partner = PARTNER[kind];
  if (!partner) return false;
  const types = voucherTypesOf(partner);
  const pool = await getReadPool();
  const request = types.reduce(
    (req, type, i) => req.input(`ptype${i}`, sql.NVarChar(40), type),
    pool.request().input('jobId', sql.NVarChar(100), jobId),
  );
  const result = await request.query<PartnerRow>(`SELECT f.status, f.signatures,
      CASE WHEN EXISTS (SELECT 1 FROM fc_vehicle_conditions c WHERE c.voucher_id = f.id) THEN 1 ELSE 0 END AS has_work
    FROM fc_vehicle_voucher_forms f
    WHERE f.job_id = @jobId AND f.status IN ('DRAFT', 'SIGNED')
      AND f.voucher_type IN (${types.map((_, i) => `@ptype${i}`).join(', ')})`);
  return result.recordset.some((v) => v.status === 'SIGNED' || hasSignatures(v.signatures) || Boolean(v.has_work));
}

/** Sections whose required signatures are all there, plus any locked section. Null for a voucher on a removed form. */
function signedSections(form: VehicleVoucherForm): ReadonlySet<string> | null {
  const template = findTemplate(form.voucherType);
  if (!template) return null;
  return new Set([...completedSignatureSections(template, form.signatures), ...Object.keys(form.sectionLocks ?? {})]);
}

/** The caller's current visit — the same derivation jobFactsOf reads its visit from. */
function currentVisit(card: DetailingCard) {
  return deriveVisitFlags(card.workshopPairs ?? [], []).currentVisitPair;
}

/** Signed sections of the job's voucher, an empty set when there is none yet (every stage unsigned), or null to pass. */
function signedStages(voucher: JobVoucher | null): ReadonlySet<string> | null {
  return voucher ? signedSections(voucher.form) : new Set<string>();
}

/**
 * A rental visit's signed stages, each leg read from the voucher that serves
 * it (its own one-section voucher, else the two-section voucher on the job —
 * read once if both legs resolve to it). A leg with no voucher is unsigned;
 * null (pass) when a leg's voucher is on a removed form.
 */
async function signedRentalStages(jobId: string, legs: readonly RentalLeg[]): Promise<ReadonlySet<string> | null> {
  const refs = await Promise.all(legs.map((leg) => findJobVoucher(jobId, 'rental', leg)));
  const loaded = new Map<number, Promise<JobVoucher | null>>();
  const signed = new Set<string>();
  for (const [i, leg] of legs.entries()) {
    const ref = refs[i];
    if (!ref) continue;
    if (!loaded.has(ref.id)) loaded.set(ref.id, readVoucher(ref.id, ref.voucherType, 'rental'));
    const sections = signedStages(await loaded.get(ref.id)!);
    if (!sections) return null;
    if (sections.has(leg)) signed.add(leg);
  }
  return signed;
}

/**
 * Back-To-Back (progress ruling b): the B job's Customer car · In, read the
 * same way as this job's stages — signed sections of B's exchange voucher; no
 * voucher yet = unsigned; a form no longer on the registry = unknown (pass).
 */
async function bJobStageState(links: BackToBackLinks): Promise<StageSignState> {
  if (!links.bJobId) return 'signed';
  const signed = signedStages(await loadVoucher(links.bJobId, 'exchange'));
  if (!signed) return 'unknown';
  return signed.has(B_JOB_STAGE_KEY) ? 'signed' : 'unsigned';
}

interface CheckInput {
  jobId: string;
  caller: SubmitCaller;
  vehicleOutcome: VehicleOutcomeCode | null;
  replacementStaysOut: boolean;
}

async function runCheck({ jobId, caller, vehicleOutcome, replacementStaysOut }: CheckInput): Promise<SubmitSignatureCheck> {
  const card = await loadCard(jobId, caller);
  if (!card || card.status === 'COMPLETED') return PASS;
  const job = jobFactsOf(card, vehicleOutcome);
  const jobKind = jobFormKind(job);
  if (jobKind === 'breakdown') return PASS;
  const legs = jobKind === 'rental' ? visitRentalLegs(job) : [];
  // A rental visit reads each leg's own voucher; any other job reads the one voucher.
  let kind: JobFormKind = jobKind;
  let signed: ReadonlySet<string> | null;
  if (legs.length > 0) {
    signed = await signedRentalStages(jobId, legs);
  } else {
    const voucher = await loadVoucher(jobId, jobKind);
    // Only a recovery can switch between the exchange form and the Service
    // Breakdown Form, so only a recovery gets the partner-form pass.
    if (!voucher && job.isRecovery === true && (await partnerHoldsWork(jobId, jobKind))) return PASS;
    // The voucher's form decides, as on the phone: a breakdown form has no stages.
    // No voucher yet: the job's own kind, nothing signed.
    kind = voucher?.kind ?? jobKind;
    if (kind === 'breakdown') return PASS;
    signed = signedStages(voucher);
  }
  if (!signed) return PASS;
  const links = await loadBackToBackLinks(jobId);
  const stageState: Record<string, StageSignState> = Object.fromEntries(
    jobStages(kind, job).map((s) => [s.sectionKey, signed.has(s.sectionKey) ? 'signed' : 'unsigned']),
  );
  const own = signGate('submit', {
    kind,
    job,
    // The pair's answer, or the stays-out choice made at this Submit press (sent with the report).
    replacementKept: currentVisit(card)?.replacementKept === true || replacementStaysOut,
    rentalLeg: job.visit?.rentalLeg ?? null,
    // A B job's Replacement · Out is waived (A went out on the parent job).
    stageState: withWaivedStages(stageState, links),
  });
  // R's job: the B job's Customer car · In too.
  const gate = withBJobStage('submit', own, links, await bJobStageState(links));
  if (!gate.reason) return PASS;
  return { ok: false, reason: gate.reason, missing: gate.missing.map((s) => s.label) };
}

/**
 * Whether the caller may Submit this job as far as voucher signatures go.
 * `vehicleOutcome` is the Recovery Form pick sent with the report (it can
 * switch a recovery to the Service Breakdown Form, which has no stages);
 * `replacementStaysOut` = the report says the replacement stays with the
 * customer (declared at the Submit press) — nothing is stored from it here.
 */
export async function checkSubmitSignatures(
  jobId: string,
  caller: SubmitCaller,
  vehicleOutcome: VehicleOutcomeCode | null,
  replacementStaysOut = false,
): Promise<SubmitSignatureCheck> {
  if (!jobMarkingEnabled() || !conditionEnabled()) return PASS;
  try {
    return await runCheck({ jobId, caller, vehicleOutcome, replacementStaysOut });
  } catch (error) {
    console.error('[sign-gates] submit signature check failed; letting the submit through', { jobId }, error);
    return PASS;
  }
}
