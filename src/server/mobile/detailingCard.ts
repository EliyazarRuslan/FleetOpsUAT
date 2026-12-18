import { agreementColumnsReady } from '@/server/detailing/agreementColumns';
import { getReadPool } from '@/lib/db';
import { canSignAgreement } from '@/lib/agreementSigning/eligibility';
import { agreementSigningEnabled } from '@/lib/agreementSigning/flag';
import { hasAgreementSigningSchema } from '@/server/agreementSigning/schema';
import { parsePhotoUrls } from '@/server/detailingPhotos';
import { parseChecklistPhotos, type ChecklistPhotos } from '@/lib/detailingChecklist';
import { isOpenRentalDetailingJob } from '@/lib/openRental';
import { parseMileage } from '@/lib/mileage';
import { sgDateString } from '@/lib/sgTime';
import {
  normalizeWorkshopScopes,
  withPairSeqs,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import type { EarlyJobView } from '@/lib/claims/earlyStart';
import { parseReportExpenses, type ReportExpense } from '@/lib/claims/reportExpenses';

/**
 * Shared server-side card shapes + row mapper for the mobile assignments
 * feed. Extracted from /api/mobile/assignments so other endpoints (e.g. the
 * recovery-lane job fallback the Recoveries Form loads when a pool job is
 * not in the caller's dispatch queue) can serve the exact same DTO.
 */

export interface BreakdownCard {
  type: 'BREAKDOWN';
  // Mobile-side dispatch bucket. Maps incidentType → ACCIDENT / BREAKDOWN so
  // the Android app can pick the right form variant without re-checking
  // incidentType. DETAILING cards always carry category='DETAILING'.
  category: 'BREAKDOWN' | 'ACCIDENT';
  id: string;
  vehicleNumber: string;
  vehicleModel: string;
  status: string;
  severity: string | null;
  urgency: string | null;
  summary: string;
  location: string | null;
  customerName: string | null;
  customerPhone: string | null;
  incidentType: string | null;
  towRequired: boolean;
  reportedAt: string;
  appointmentAt: string | null;
  jobRef: string | null;
  /** CCE-entered SRT form payload (fc_breakdown_prefills) — pre-populates the mobile form. */
  prefill: Record<string, unknown> | null;
}

/** This CCR's effective (un-amended) detailing_reports row for a completed visit. */
export interface EffectiveReport {
  id: string;
  visitSeq: number | null;
  numberOfDetail: number;
  majorJobClaim: string | null;
  totalTripAllowance: number;
  /** false for failed-visit rows (reviewed in the Timesheet, never amended). */
  amendable: boolean;
  claimStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  /** Vehicle expenses filed on this visit — the completed form shows them (its draft no longer does). */
  expenses: ReportExpense[];
}

export interface DetailingCard {
  type: 'DETAILING';
  category: 'DETAILING';
  id: string;
  dispatchId: string;
  detailNo: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  addressOfDetail: string | null;
  purposeOfDetail: string | null;
  jobPic: string | null;
  replacementVehicle: string | null;
  replacementVehicleModel: string | null;
  startTime: string | null;
  timeSlot: string | null;
  userName: string | null;
  contactNumber: string | null;
  agreementNo: string | null;
  agreementStatus: string | null;
  obuNumber: string | null;
  fuelType: string | null;
  /** Replacement vehicle's fleet-master fuel type (normalised code). */
  replacementFuelType: string | null;
  /** Raw fleet-master vehicle_type (flv / flr) — picks the condition diagram. */
  vehicleType?: string | null;
  replacementVehicleType?: string | null;
  /** Customer contact email on the job (fc_detailing_jobs.user_email). */
  userEmail?: string | null;
  /** Primary vehicle's fleet-master service record — the Current Mileage
   *  floor on the mobile Start gate. Null when missing or unparseable. */
  lastServicingMileage: number | null;
  lastServicingDate: string | null;
  nextServicingMileage: number | null;
  /** Latest odometer reading keyed in at a visit Start (fc_detailing_jobs.current_mileage). */
  currentMileage: number | null;
  /** Replacement vehicle's fleet service record (its dashboard-check floor). */
  replacementLastServicingMileage: number | null;
  replacementLastServicingDate: string | null;
  replacementNextServicingMileage: number | null;
  /** Replacement dashboard checks already filed (fc_vehicle_readings): the
   *  HANDOVER odometer (null = not handed over yet) and whether RETURN exists. */
  replacementHandoverKm: number | null;
  replacementReturnDone: boolean;
  /** Visit seqs with a customer-vehicle reading (START, COLLECTED or RETURN); 0 = a legacy row with no visit. */
  customerReadVisitSeqs: number[];
  /** Visit seqs whose Start read the REPLACEMENT — Delivered need not ask for its handover there. */
  replacementStartVisitSeqs: number[];
  /** The caller's current visit (assignedPairSeq) carries replacementKeptAt —
   *  the replacement stayed with the customer, so its RETURN check is off
   *  for this visit only. */
  replacementKeptThisVisit: boolean;
  company: string | null;
  jobScope: string | null;
  remarks: string | null;
  /** What was done on the job (mobile Action Taken). */
  actionTaken: string | null;
  detailDate: string | null;
  dispatchedAt: string;
  jobRef: string | null;
  /** Saved photo attachments (fc_detailing_jobs.photo_urls). */
  photoUrls: string[];
  /** Vehicle Checklist shots by category (fc_detailing_jobs.checklist_photos). */
  checklistPhotos: ChecklistPhotos;
  /** Mid-job form draft saved from mobile (fc_detailing_jobs.mobile_draft). */
  draft: Record<string, unknown> | null;
  /** Who pressed Start on this job (fc_detailing_jobs.attended_by). */
  attendedBy: string | null;
  /** Traffic-assigned CCR/SRT from the planner "Pick Up By" dropdown (fc_detailing_jobs.pick_up_by). */
  pickUpBy: string | null;
  /** Job status (fc_detailing_jobs.status). */
  status: string | null;
  /** Who completed the job (fc_detailing_jobs.completed_by). */
  completedBy: string | null;
  /** When the job was last updated / completed (fc_detailing_jobs.updated_at, ISO). */
  completedAt: string | null;
  /** Reopen-request state (fc_detailing_jobs.reopen_status, e.g. 'PENDING'). */
  reopenStatus: string | null;
  /** Open Rental handoff — routes to Rentals tab instead of detailing form. */
  isOpenRental: boolean;
  /** Custody of the replacement (loan) vehicle for this job (fc_vehicle_custody):
   *  NONE = at HQ, OUT = handed out (open leg), RETURNED = latest leg closed. */
  replacementCustody: 'NONE' | 'OUT' | 'RETURNED' | 'DELIVERED';
  /** Scopes of the workshop pairs assigned to THIS CCR (pair.ccr matches the
   *  mobile user's name). Null when no pair names them — card falls back to
   *  the full job scope. */
  assignedScope: string | null;
  /** Stable visit number of this CCR's current pair (-01…-10) — persisted on
   *  the pair, so it continues across the job's lifetime instead of tracking
   *  the pair's (re-orderable) position in the array. */
  assignedPairSeq: number | null;
  /** Per-CCR job number: `{jobRef|detailNo}-NN` (NN = assignedPairSeq).
   *  Filled after jobRef enrichment. */
  assignedDetailNo: string | null;
  /** True when every pair assigned to this CCR is already marked completed. */
  assignedScopeCompleted: boolean;
  /** True while ANY workshop pair (any CCR's) is still open — gates Submit
   *  Job on mobile until the CCE flags Ready To Return. */
  anyPairOutstanding: boolean;
  /** All workshop & job scope pairs on the job — mirrors the planner's
   *  Workshop & Job Scope rows so mobile shows the same picture. */
  workshopPairs: MobileWorkshopPair[];
  /** Explicit replacement decision from the planner: 'NONE' = replacement not
   *  needed (mobile hides the replacement fields); 'NEEDED' or null otherwise. */
  replacementDecision: string | null;
  /** Whether the caller's CURRENT visit (first outstanding pair) has had its
   *  Start pressed. Null when the caller has no outstanding pair — the form
   *  falls back to the job-level attendedBy gate. */
  visitStarted: boolean | null;
  /** Whether the caller's CURRENT visit has had Collected pressed. Null when
   *  the caller has no outstanding pair. */
  visitCollected: boolean | null;
  /** Whether the caller's CURRENT visit has had Return pressed (vehicle handed
   *  back). Null when the caller has no outstanding pair. */
  visitReturned: boolean | null;
  /** Whether the caller's CURRENT visit has had Delivered pressed (vehicle
   *  handed to the customer). Null when the caller has no outstanding pair. */
  visitDelivered: boolean | null;
  /** The caller can collect an awaiting signature on their open handover leg,
   *  or on an eligible live job with no explicit handover legs. */
  agreementToSign: boolean;
  /** Completed tab only: this CCR's effective filed report for the card's
   *  visit (null on the active feed and when nothing matches). */
  effectiveReport: EffectiveReport | null;
  /** Early Job $25 for the caller's visit (spec 2026-10-14); attached by the
   *  active feed, absent elsewhere. */
  earlyJob?: EarlyJobView | null;
  /** Back-To-Back (2026-12-02): fc_back_to_back exists — the phone may offer it. Absent on older cached cards. */
  backToBackEnabled?: boolean;
  /** 'source' = this job started a Back-To-Back; 'b-job' = this job is one's B job (a chained job is both: read the ids). */
  backToBackRole?: 'source' | 'b-job' | null;
  /** B job: the job the replacement (A) was handed out on. */
  backToBackParentJobId?: string | null;
  /** Source job: the B job its Back-To-Back created. */
  backToBackBJobId?: string | null;
  /** This job started a Back-To-Back that is still OPEN (a B job may still chain its own). */
  hasOpenBackToBack?: boolean;
}

export type AssignmentCard = BreakdownCard | DetailingCard;

/** Known mobile fuel-type option codes (mirrors FUEL_TYPE_OPTIONS on the
 *  detailing form). */
const FUEL_TYPE_CODES = new Set([
  'PETROL', 'DIESEL', 'PETROL_HYBRID', 'DIESEL_HYBRID', 'ELECTRIC', 'OTHER',
]);

/** Trimmed string or null for blank / non-string DB values. */
function trimOrNull(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

/** Normalize a fleet-master fuel_type value ("Petrol Hybrid", "diesel") to
 *  the mobile form's option code; unknown values → null (left unselected). */
function normalizeFuelType(raw: unknown): string | null {
  const code = String(raw ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  return FUEL_TYPE_CODES.has(code) ? code : null;
}

/** Defensive parse of the mobile_draft JSON column. */
function parseDraft(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const val = JSON.parse(raw);
    return val && typeof val === 'object' && !Array.isArray(val)
      ? (val as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Explicit fc_detailing_jobs (alias `j`) column list consumed by
 * mapDetailingRow. Replaces `SELECT *` so each mobile poll skips unused wide
 * columns. `mobile_draft` (NVARCHAR(MAX)) is kept because mapDetailingRow reads
 * it into `draft`. A LEFT JOIN onto fc_fleet_listing (alias `fl`) supplies the
 * live replacement-vehicle model as `live_replacement_model`. An OUTER APPLY
 * (alias `cust`) pulls the newest custody leg for the job's replacement vehicle
 * — `custody_id` distinguishes NONE (no row) from OUT/RETURNED, `custody_in_at`
 * separates OUT (open leg) from RETURNED (closed).
 */
export const DETAILING_COLUMNS = `
  j.id, j.job_date, j.date_of_actual_detail, j.detail_id, j.vehicle_number,
  j.vehicle_model, j.address, j.job_type, j.job_pic, j.replacement_vehicle,
  j.replacement_vehicle_model, j.job_time, j.time_slot, j.job_timing,
  j.username, j.contact_number, j.company, j.job_scope, j.remarks, j.action_taken,
  j.workshop_scopes, j.replacement_decision,
  j.photo_urls, j.checklist_photos, j.mobile_draft, j.attended_by, j.pick_up_by, j.status,
  j.completed_by, j.updated_at, j.reopen_status, j.current_mileage, j.user_email,
  fl.model AS live_replacement_model,
  flv.obu_number AS veh_obu_number, flv.fuel_type AS veh_fuel_type,
  flv.last_servicing_mileage AS veh_last_svc_km, flv.last_servicing_date AS veh_last_svc_date,
  flv.next_servicing_mileage AS veh_next_svc_km, flv.vehicle_type AS veh_vehicle_type,
  flr.fuel_type AS rpl_fuel_type, flr.vehicle_type AS rpl_vehicle_type,
  flr.last_servicing_mileage AS rpl_last_svc_km, flr.last_servicing_date AS rpl_last_svc_date,
  flr.next_servicing_mileage AS rpl_next_svc_km,
  (SELECT TOP 1 vr.odometer_km FROM fc_vehicle_readings vr
    WHERE vr.job_id = j.id AND vr.role = 'REPLACEMENT' AND vr.stage = 'HANDOVER'
    ORDER BY vr.captured_at DESC) AS rpl_handover_km,
  CASE WHEN EXISTS (SELECT 1 FROM fc_vehicle_readings vr
    WHERE vr.job_id = j.id AND vr.role = 'REPLACEMENT' AND vr.stage = 'RETURN') THEN 1 ELSE 0 END AS rpl_return_done,
  (SELECT STRING_AGG(CAST(ISNULL(vr.visit_seq, 0) AS VARCHAR(10)), ',') FROM fc_vehicle_readings vr
    WHERE vr.job_id = j.id AND vr.role = 'USER') AS user_read_seqs,
  (SELECT STRING_AGG(CAST(ISNULL(vr.visit_seq, 0) AS VARCHAR(10)), ',') FROM fc_vehicle_readings vr
    WHERE vr.job_id = j.id AND vr.role = 'REPLACEMENT' AND vr.stage = 'START') AS rpl_start_seqs,
  cust.id AS custody_id, cust.in_at AS custody_in_at, cust.notes AS custody_notes`;

/** Fleet-master joins for the job's PRIMARY vehicle (OBU number, fuel type,
 *  service mileage for the Start gate) and its REPLACEMENT (fuel type) so the mobile form prefills both. */
export const VEHICLE_FLEET_JOIN = `
  LEFT JOIN fc_fleet_listing flv ON flv.vehicle_no = j.vehicle_number
  LEFT JOIN fc_fleet_listing flr ON flr.vehicle_no = j.replacement_vehicle`;

/**
 * OUTER APPLY joined onto fc_detailing_jobs (alias `j`) to resolve the newest
 * custody leg for the job. Match on job_id ALONE — a rejection nulls
 * j.replacement_vehicle while the leg is still open, so a plate predicate
 * would hide the leg and strand "Returned HQ". Both open and completed
 * detailing queries append this. A Back-To-Back leg (purpose BACK_TO_BACK:
 * the customer's other car B, collected on its B job) is not the
 * replacement's custody, so it never answers here.
 */
export const CUSTODY_APPLY = `
  OUTER APPLY (
    SELECT TOP 1 c.id, c.in_at, c.notes, c.vehicle_no AS custody_vehicle_no
    FROM fc_vehicle_custody c
    WHERE c.job_id = j.id AND ISNULL(c.purpose, '') <> 'BACK_TO_BACK'
    ORDER BY c.out_at DESC
  ) cust`;

/** Map an fc_detailing_jobs row to the DetailingCard DTO. A pair is "mine" when
 *  its `ccrEmail` matches the caller's email (the stable identity key); when a
 *  pair has no `ccrEmail` (legacy rows), fall back to matching `ccr` against the
 *  caller's full name. */
/** `"1,0,3"` (STRING_AGG of visit seqs, 0 = legacy NULL) → distinct numbers. */
export function parseSeqList(list: unknown): number[] {
  if (typeof list !== 'string' || !list.trim()) return [];
  return [...new Set(list.split(',').map((v) => Number(v.trim())).filter((n) => Number.isInteger(n) && n >= 0))];
}

export function mapDetailingRow(
  j: Record<string, unknown>,
  ccrName: string | null,
  ccrEmail: string | null,
  view: 'active' | 'completed' = 'active',
): DetailingCard {
  // A SQL `date` arrives as local midnight (useUTC: false) — read its Singapore
  // calendar day; through UTC it would land on the day before.
  const jobDate = j.job_date instanceof Date
    ? sgDateString(j.job_date)
    : (j.job_date as string | null) ?? null;
  const detailDate = ((j.date_of_actual_detail as string) ?? jobDate) ?? null;

  // Per-CCR scoping: a job's workshop pairs can be assigned to different
  // CCRs — each should only see their own scope(s) on mobile.
  const pairs = normalizeWorkshopScopes(
    typeof j.workshop_scopes === 'string' ? j.workshop_scopes : null,
  );
  const meName = (ccrName ?? '').trim().toLowerCase();
  const meEmail = (ccrEmail ?? '').trim().toLowerCase();
  const pairIsMine = (p: (typeof pairs)[number]): boolean => {
    const pe = (p.ccrEmail ?? '').trim().toLowerCase();
    return pe
      ? meEmail !== '' && pe === meEmail
      : meName !== '' && (p.ccr ?? '').trim().toLowerCase() === meName;
  };
  // Suffix (-01…-10) = the pair's STABLE visit number, persisted on the pair.
  // Not the array position: dispatching a pair moves it to the front of the
  // array, which used to renumber a late visit (the Ready-To-Return leg) back
  // to -01. Pairs with no stored seq are numbered from their position.
  const withSeq = withPairSeqs(pairs);
  const mine = withSeq.filter(pairIsMine);
  const mineCompleted = mine.filter((p) => p.completed === true);
  const mineOutstanding = mine.filter(
    (p) => p.completed !== true && p.unsuccessful !== true,
  );
  // The active card surfaces the next outstanding visit; the completed view
  // surfaces the visits already done.
  const scopeList = view === 'completed'
    ? (mineCompleted.length > 0 ? mineCompleted : mine)
    : (mineOutstanding.length > 0 ? mineOutstanding : mine);
  const visitSeq = scopeList[0]?.seq ?? null;
  // Full pair list for the mobile form — same rows the planner shows, with
  // blank drafts dropped and each pair flagged when it belongs to the caller.
  // Iterates withSeq so the stable visit number rides along: the client needs
  // it to tell a recovery job's original scope (seq 1) from later-added ones.
  const workshopPairs: MobileWorkshopPair[] = withSeq.flatMap((p) => {
    const workshop = (p.workshop ?? '').trim();
    const scope = (p.scope ?? '').trim();
    if (!workshop && !scope) return [];
    return [{
      workshop,
      scope,
      seq: p.seq ?? 0,
      ccr: (p.ccr ?? '').trim() || null,
      completed: p.completed === true,
      unsuccessful: p.unsuccessful === true,
      mine: pairIsMine(p),
      started: Boolean(p.startedAt),
      startedAt: p.startedAt ?? null,
      dispatchedAt: p.dispatchedAt ?? null,
      collected: Boolean(p.collectedAt),
      returned: Boolean(p.returnedAt),
      delivered: Boolean(p.deliveredAt),
      replacementKept: Boolean(p.replacementKeptAt),
      photos: p.photos ?? [],
    }];
  });
  const assignedScope = scopeList.flatMap((p) => (p.scope ? [p.scope] : [])).join(' · ') || null;
  const assignedPairSeq = visitSeq;
  const assignedScopeCompleted = mine.length > 0 && mine.every((p) => p.completed === true);
  // ANY pair (mine or another CCR's) still open — gates Submit Job on mobile
  // until the CCE flags Ready To Return.
  const anyPairOutstanding = pairs.some(
    (p) => (p.workshop?.trim() || p.scope?.trim()) && p.completed !== true && p.unsuccessful !== true,
  );

  return {
    type: 'DETAILING',
    category: 'DETAILING',
    id: j.id as string,
    // No dispatch row in the shared-queue model — reuse the job id so the
    // form has a stable handle; the report endpoint treats it as optional.
    dispatchId: j.id as string,
    detailNo: (j.detail_id as string) ?? null,
    vehicleNumber: (j.vehicle_number as string) ?? null,
    vehicleModel: (j.vehicle_model as string) ?? null,
    agreementNo: (j.agreement_no as string | null)?.trim() || null,
    agreementStatus: (j.agreement_status as string | null)?.trim() || null,
    addressOfDetail: (j.address as string) ?? null,
    purposeOfDetail: (j.job_type as string) ?? null,
    jobPic: (j.job_pic as string) ?? null,
    replacementVehicle: (j.replacement_vehicle as string) ?? null,
    // Prefer the LIVE fleet model (LEFT JOIN fc_fleet_listing on
    // replacement_vehicle = vehicle_no) so a corrected fleet model reflects on
    // mobile; fall back to the frozen snapshot when the join finds no row.
    replacementVehicleModel:
      ((j.live_replacement_model as string | null) ??
        (j.replacement_vehicle_model as string | null)) ?? null,
    startTime: (j.job_time as string) ?? null,
    timeSlot: ((j.time_slot as string) ?? (j.job_timing as string)) ?? null,
    userName: (j.username as string) ?? null,
    contactNumber: (j.contact_number as string) ?? null,
    // Fleet-master snapshot for the primary vehicle (fc_fleet_listing).
    obuNumber: ((j.veh_obu_number as string | null) ?? '').trim() || null,
    fuelType: normalizeFuelType(j.veh_fuel_type),
    replacementFuelType: normalizeFuelType(j.rpl_fuel_type),
    vehicleType: trimOrNull(j.veh_vehicle_type),
    replacementVehicleType: trimOrNull(j.rpl_vehicle_type),
    userEmail: trimOrNull(j.user_email),
    lastServicingMileage: parseMileage(j.veh_last_svc_km),
    lastServicingDate: ((j.veh_last_svc_date as string | null) ?? '').trim() || null,
    nextServicingMileage: parseMileage(j.veh_next_svc_km),
    currentMileage: parseMileage(j.current_mileage),
    replacementLastServicingMileage: parseMileage(j.rpl_last_svc_km),
    replacementLastServicingDate: ((j.rpl_last_svc_date as string | null) ?? '').trim() || null,
    replacementNextServicingMileage: parseMileage(j.rpl_next_svc_km),
    replacementHandoverKm: parseMileage(j.rpl_handover_km),
    replacementReturnDone: Number(j.rpl_return_done) === 1,
    customerReadVisitSeqs: parseSeqList(j.user_read_seqs),
    replacementStartVisitSeqs: parseSeqList(j.rpl_start_seqs),
    replacementKeptThisVisit: Boolean(scopeList[0]?.replacementKeptAt),
    company: (j.company as string) ?? null,
    jobScope: (j.job_scope as string) ?? null,
    remarks: (j.remarks as string) ?? null,
    actionTaken: (j.action_taken as string | null) ?? null,
    detailDate,
    dispatchedAt: detailDate ?? jobDate ?? '',
    jobRef: null,
    photoUrls: parsePhotoUrls(j.photo_urls),
    checklistPhotos: parseChecklistPhotos(j.checklist_photos),
    draft: parseDraft(j.mobile_draft),
    attendedBy: (j.attended_by as string) ?? null,
    pickUpBy: ((j.pick_up_by as string | null) ?? '').trim() || null,
    status: (j.status as string) ?? null,
    completedBy: (j.completed_by as string) ?? null,
    completedAt: j.updated_at instanceof Date
      ? j.updated_at.toISOString()
      : (j.updated_at as string | null) ?? null,
    reopenStatus: (j.reopen_status as string) ?? null,
    isOpenRental: isOpenRentalDetailingJob({
      purposeOfDetail: j.job_type as string | null,
      jobScope: j.job_scope as string | null,
      timeSlot: ((j.time_slot as string) ?? (j.job_timing as string)) ?? null,
    }),
    // No custody row → NONE; open leg (in_at NULL) → OUT; closed leg →
    // DELIVERED when it ended at the customer (notes marker), else RETURNED.
    replacementCustody:
      j.custody_id == null
        ? 'NONE'
        : j.custody_in_at == null
          ? 'OUT'
          : String(j.custody_notes ?? '').startsWith('Delivered')
            ? 'DELIVERED'
            : 'RETURNED',
    assignedScope,
    assignedPairSeq,
    assignedDetailNo: null, // filled after jobRef enrichment
    assignedScopeCompleted,
    anyPairOutstanding,
    workshopPairs,
    replacementDecision: ((j.replacement_decision as string | null) ?? '').trim() || null,
    visitStarted:
      mineOutstanding.length > 0 ? Boolean(mineOutstanding[0].startedAt) : null,
    visitCollected:
      mineOutstanding.length > 0 ? Boolean(mineOutstanding[0].collectedAt) : null,
    visitReturned:
      mineOutstanding.length > 0 ? Boolean(mineOutstanding[0].returnedAt) : null,
    visitDelivered:
      mineOutstanding.length > 0 ? Boolean(mineOutstanding[0].deliveredAt) : null,
    // Never on history: a completed visit or job has nothing left to sign.
    agreementToSign: view !== 'completed' && j.status !== 'COMPLETED'
      && Number(j.agreement_to_sign) === 1 && canSignAgreement({
        jobType: j.job_type as string | null, jobScope: j.job_scope as string | null,
        timeSlot: j.time_slot as string | null, status: j.status as string | null,
      }, pairs, pairIsMine),
    effectiveReport: null, // filled by attachEffectiveReports on the completed tab
  };
}

/** Row shape of the completed-tab effective-reports query (see the
 *  assignments route): detailing_reports LEFT JOIN fc_runner_submissions. */
export interface EffectiveReportRow {
  id: string;
  detailing_job_id: string;
  visit_seq: number | null;
  number_of_detail: number | null;
  major_job_claim: string | null;
  total_trip_allowance: number | string | null;
  failed_at: Date | string | null;
  approval_status: string | null;
  vehicle_expenses?: string | null;
}

const CLAIM_STATUSES = new Set(['PENDING', 'APPROVED', 'REJECTED']);

function toEffectiveReport(r: EffectiveReportRow): EffectiveReport {
  const status = String(r.approval_status ?? '').trim().toUpperCase();
  return {
    id: r.id,
    visitSeq: r.visit_seq ?? null,
    numberOfDetail: Number(r.number_of_detail ?? 0),
    majorJobClaim: ((r.major_job_claim as string | null) ?? '').trim() || null,
    totalTripAllowance: Number(r.total_trip_allowance ?? 0),
    amendable: r.failed_at == null,
    claimStatus: CLAIM_STATUSES.has(status) ? (status as EffectiveReport['claimStatus']) : null,
    expenses: parseReportExpenses(r.vehicle_expenses),
  };
}

/**
 * Pair each completed-visit card with this CCR's effective report: match on
 * `detailing_job_id === card.id` and `visit_seq === card.assignedPairSeq`. A
 * legacy row with no visit_seq attaches only when it is the job's sole row
 * AND the job has a single card — otherwise the card gets null. Returns new
 * card objects; the input is not mutated.
 */
export function attachEffectiveReports(
  cards: readonly DetailingCard[],
  rows: readonly EffectiveReportRow[],
): DetailingCard[] {
  const byJob = new Map<string, EffectiveReportRow[]>();
  for (const r of rows) byJob.set(r.detailing_job_id, [...(byJob.get(r.detailing_job_id) ?? []), r]);
  const cardsPerJob = new Map<string, number>();
  for (const c of cards) cardsPerJob.set(c.id, (cardsPerJob.get(c.id) ?? 0) + 1);

  return cards.map((card) => {
    const jobRows = byJob.get(card.id) ?? [];
    const exact = card.assignedPairSeq != null
      ? jobRows.find((r) => r.visit_seq === card.assignedPairSeq)
      : undefined;
    const legacy = !exact && jobRows.length === 1 && jobRows[0].visit_seq == null && cardsPerJob.get(card.id) === 1
      ? jobRows[0]
      : undefined;
    const match = exact ?? legacy;
    return { ...card, effectiveReport: match ? toEffectiveReport(match) : null };
  });
}


/** 1 when the job's rental agreement awaits the customer's signature (fc_job_agreement_signings). */
export const AGREEMENT_TO_SIGN_COLUMN = `,
  CASE WHEN EXISTS (SELECT 1 FROM fc_job_agreement_signings s
    WHERE s.job_id = j.id AND s.status = 'awaiting') THEN 1 ELSE 0 END AS agreement_to_sign`;

/** How long a missing schema or a failed probe is remembered before the next probe (phones poll often). */
export const SIGNING_PROBE_RETRY_MS = 60_000;
let probeHeldUntil = 0;

/** Test hook: forget a remembered negative probe. */
export function resetSigningCardProbe() {
  probeHeldUntil = 0;
}

/**
 * Feature flag and schema both on; a failed probe reads as off (the card simply
 * shows no badge). A negative answer is held for {@link SIGNING_PROBE_RETRY_MS}
 * so an unmigrated server is not probed on every poll (a positive one is
 * cached by the schema module itself).
 */
async function signingCardReady(now = Date.now()): Promise<boolean> {
  if (!agreementSigningEnabled() || now < probeHeldUntil) return false;
  let ready = false;
  try {
    ready = await hasAgreementSigningSchema(await getReadPool());
  } catch (error) {
    console.error('[agreement-signing] card schema probe failed', error);
  }
  if (!ready) probeHeldUntil = now + SIGNING_PROBE_RETRY_MS;
  return ready;
}

/** Only phone reads need the office agreement and the signing flag. Internal scope checks keep their base projection. */
export async function mobileDetailingColumns() {
  const base = await agreementColumnsReady() ? DETAILING_COLUMNS + ', j.agreement_no, j.agreement_status' : DETAILING_COLUMNS;
  return await signingCardReady() ? base + AGREEMENT_TO_SIGN_COLUMN : base;
}
