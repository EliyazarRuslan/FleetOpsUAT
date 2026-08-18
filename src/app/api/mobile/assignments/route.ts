import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { parsePhotoUrls } from '@/server/detailingPhotos';
import { parseChecklistPhotos, type ChecklistPhotos } from '@/lib/detailingChecklist';
import { isOpenRentalDetailingJob } from '@/lib/openRental';
import { getVehiclesWithClosedOpenRentalHandoff } from '@/server/closeRental';
import {
  normalizeWorkshopScopes,
  withPairSeqs,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { isStillInvolved } from '@/lib/mobile/assignmentVisibility';
import type { MobileWorkshopPair } from '@/lib/mobile/types';

/**
 * GET /api/mobile/assignments
 *
 * Returns the driver's open queue. Combines two sources:
 *
 *   1. BreakdownCase rows where assigned_to → web User matching this mobile
 *      user's email. Legacy linkage retained for breakdowns already routed
 *      via Recoveries → Dispatch.
 *
 *   2. fc_mobile_dispatches rows where mobile_user_id = caller. Generic
 *      polymorphic link supporting DETAILING / ACCIDENT / future case types
 *      that don't have a typed FK on the source table.
 *
 * Output shape is a tagged-union DTO consumed by the Android app's
 * AssignmentDto. The `type` field selects which form the app opens on tap.
 */

interface BreakdownCard {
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
  /** Dispatched to this caller (or caller is admin). Jobs tab filters on this;
   *  the Recovery tab shows the whole pool regardless. */
  mine: boolean;
}

interface DetailingCard {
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
  obuNumber: string | null;
  fuelType: string | null;
  company: string | null;
  jobScope: string | null;
  remarks: string | null;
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
}

type AssignmentCard = BreakdownCard | DetailingCard;

/** Known mobile fuel-type option codes (mirrors FUEL_TYPE_OPTIONS on the
 *  detailing form). */
const FUEL_TYPE_CODES = new Set([
  'PETROL', 'DIESEL', 'PETROL_HYBRID', 'DIESEL_HYBRID', 'ELECTRIC', 'OTHER',
]);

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
const DETAILING_COLUMNS = `
  j.id, j.job_date, j.date_of_actual_detail, j.detail_id, j.vehicle_number,
  j.vehicle_model, j.address, j.job_type, j.job_pic, j.replacement_vehicle,
  j.replacement_vehicle_model, j.job_time, j.time_slot, j.job_timing,
  j.username, j.contact_number, j.company, j.job_scope, j.remarks,
  j.workshop_scopes, j.replacement_decision,
  j.photo_urls, j.checklist_photos, j.mobile_draft, j.attended_by, j.pick_up_by, j.status,
  j.completed_by, j.updated_at, j.reopen_status,
  fl.model AS live_replacement_model,
  flv.obu_number AS veh_obu_number, flv.fuel_type AS veh_fuel_type,
  cust.id AS custody_id, cust.in_at AS custody_in_at, cust.notes AS custody_notes`;

/** Fleet-master join for the job's PRIMARY vehicle — supplies OBU number +
 *  fuel type so the mobile form prefills from fleet. */
const VEHICLE_FLEET_JOIN = `
  LEFT JOIN fc_fleet_listing flv ON flv.vehicle_no = j.vehicle_number`;

/**
 * OUTER APPLY joined onto fc_detailing_jobs (alias `j`) to resolve the newest
 * custody leg for the job. Match on job_id ALONE — a rejection nulls
 * j.replacement_vehicle while the leg is still open, so a plate predicate
 * would hide the leg and strand "Returned HQ". Both open and completed
 * detailing queries append this.
 */
const CUSTODY_APPLY = `
  OUTER APPLY (
    SELECT TOP 1 c.id, c.in_at, c.notes, c.vehicle_no AS custody_vehicle_no
    FROM fc_vehicle_custody c
    WHERE c.job_id = j.id
    ORDER BY c.out_at DESC
  ) cust`;

/** Map an fc_detailing_jobs row to the DetailingCard DTO. A pair is "mine" when
 *  its `ccrEmail` matches the caller's email (the stable identity key); when a
 *  pair has no `ccrEmail` (legacy rows), fall back to matching `ccr` against the
 *  caller's full name. */
function mapDetailingRow(
  j: Record<string, unknown>,
  ccrName: string | null,
  ccrEmail: string | null,
  view: 'active' | 'completed' = 'active',
): DetailingCard {
  const jobDate = j.job_date instanceof Date
    ? j.job_date.toISOString().slice(0, 10)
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
  const workshopPairs: MobileWorkshopPair[] = pairs.flatMap((p) => {
    const workshop = (p.workshop ?? '').trim();
    const scope = (p.scope ?? '').trim();
    if (!workshop && !scope) return [];
    return [{
      workshop,
      scope,
      ccr: (p.ccr ?? '').trim() || null,
      completed: p.completed === true,
      unsuccessful: p.unsuccessful === true,
      mine: pairIsMine(p),
      started: Boolean(p.startedAt),
      collected: Boolean(p.collectedAt),
      returned: Boolean(p.returnedAt),
      delivered: Boolean(p.deliveredAt),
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
    company: (j.company as string) ?? null,
    jobScope: (j.job_scope as string) ?? null,
    remarks: (j.remarks as string) ?? null,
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
  };
}

/** Completed tab: one card per completed visit (-01, -02, …), not one per
 *  job — a 4-visit job must show all four history entries. Clones the base
 *  card with each visit's own seq/scope/completion stamp; the -NN suffix is
 *  stamped later by stampAssignedDetailNos from assignedPairSeq. */
function expandCompletedVisits(
  card: DetailingCard,
  j: Record<string, unknown>,
  ccrName: string | null,
  ccrEmail: string | null,
): DetailingCard[] {
  const pairs = withPairSeqs(normalizeWorkshopScopes(
    typeof j.workshop_scopes === 'string' ? j.workshop_scopes : null,
  ));
  const meName = (ccrName ?? '').trim().toLowerCase();
  const meEmail = (ccrEmail ?? '').trim().toLowerCase();
  const mineCompleted = pairs.filter((p) => {
    const pe = (p.ccrEmail ?? '').trim().toLowerCase();
    const isMine = pe
      ? meEmail !== '' && pe === meEmail
      : meName !== '' && (p.ccr ?? '').trim().toLowerCase() === meName;
    return isMine && p.completed === true;
  });
  if (mineCompleted.length <= 1) return [card];
  return mineCompleted.map((p) => ({
    ...card,
    assignedPairSeq: p.seq ?? null,
    assignedScope: (p.scope ?? '').trim() || null,
    // Per-visit completion stamp when the pair carries one — keeps the
    // newest-first sort honest across a job's multiple visits.
    completedAt: p.completedAt ?? card.completedAt,
  }));
}

/** Per-CCR job number: `{jobRef|detailNo}-NN`. Runs AFTER enrichJobRefs so
 *  the runner job_ref (e.g. CRSVC00037) is the preferred base. */
function stampAssignedDetailNos(cards: AssignmentCard[]): void {
  for (const c of cards) {
    if (c.type !== 'DETAILING' || c.assignedPairSeq == null) continue;
    const base = c.jobRef || c.detailNo;
    if (base) c.assignedDetailNo = `${base}-${String(c.assignedPairSeq).padStart(2, '0')}`;
  }
}

// Per-IN-query parameter cap. Cards span two sources (Prisma breakdowns +
// raw detailing), so jobRef enrichment cannot be folded cleanly into the
// detailing SELECT; instead the IN(...) lookup is batched to stay well under
// SQL Server's 2100-parameter ceiling and bound the query size per poll.
const JOB_REF_BATCH_SIZE = 500;

/** Stamp each card's jobRef from fc_runner_tokens (in place). */
async function enrichJobRefs(
  pool: Awaited<ReturnType<typeof getReadPool>>,
  cards: AssignmentCard[],
): Promise<void> {
  if (cards.length === 0) return;

  const refMap = new Map<string, string>();
  for (let start = 0; start < cards.length; start += JOB_REF_BATCH_SIZE) {
    const batch = cards.slice(start, start + JOB_REF_BATCH_SIZE);
    const tokenReq = pool.request();
    const inParams = batch.map((c, i) => {
      tokenReq.input(`id${i}`, sql.NVarChar(100), c.id);
      return `@id${i}`;
    });
    const tokenResult = await tokenReq.query<{ job_id: string; job_ref: string }>(
      `SELECT job_id, MAX(job_ref) AS job_ref
       FROM fc_runner_tokens
       WHERE job_id IN (${inParams.join(',')})
       GROUP BY job_id`,
    );
    for (const r of tokenResult.recordset) {
      refMap.set(r.job_id, r.job_ref);
    }
  }

  for (const card of cards) {
    card.jobRef = refMap.get(card.id) ?? null;
    if (card.type === 'DETAILING' && !card.detailNo) {
      card.detailNo = card.jobRef;
    }
  }
}

/** Build a parameterized `AND j.id IN (...)` filter scoping detailing rows to a
 *  mobile user's dispatches. `null` = admin (no restriction); `[]` = restrict to
 *  nothing. Binds the inputs onto the given request. */
function detailingIdFilter(req: sql.Request, ids: string[] | null): string {
  if (ids === null) return '';
  if (ids.length === 0) return ' AND 1 = 0';
  const params = ids.map((id, i) => {
    const p = `dsid${i}`;
    req.input(p, sql.NVarChar(100), id);
    return `@${p}`;
  });
  return ` AND j.id IN (${params.join(', ')})`;
}

export async function GET(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    // Scope jobs to the CCR/SRT they were assigned to (fc_mobile_dispatches,
    // written when a CCE sends/dispatches a job). Admins/managers see all.
    const isAdmin = mobileUser.role === 'super_admin' || mobileUser.role === 'branch_manager';
    let detailingIds: string[] | null = null; // null = no restriction (admin)
    // Breakdown/accident cases are a SHARED POOL: every open case is served to
    // every CCR/SRT (same rule as /api/mobile/recoveries), so a breakdown
    // created on the web appears on mobile immediately with no dispatch step.
    // Dispatches still mark ownership — `myBreakdownIds` drives the card's
    // `mine` flag (Jobs tab shows only mine; the Recovery tab shows the pool).
    const myBreakdownIds = new Set<string>();
    if (!isAdmin) {
      const dispatches = await db.mobileDispatch.findMany({
        where: { mobileUserId: mobileUser.id, status: { notIn: ['CANCELLED', 'COMPLETED'] } },
        select: { caseType: true, caseId: true },
      });
      detailingIds = [];
      for (const d of dispatches) {
        if (d.caseType === 'DETAILING') detailingIds.push(d.caseId);
        else if (d.caseType === 'BREAKDOWN' || d.caseType === 'ACCIDENT') myBreakdownIds.add(d.caseId);
      }
      // Every open case also grants its SOURCE detailing job (the CRSR planner
      // row the case was replicated from) — the Recoveries Form loads that job
      // through this feed, so pool visibility must unlock it for everyone.
      const sourceLinks = await db.breakdownCase.findMany({
        where: { status: 'OPEN', sourceDetailingJobId: { not: null } },
        select: { sourceDetailingJobId: true },
      });
      const seen = new Set(detailingIds);
      for (const link of sourceLinks) {
        if (link.sourceDetailingJobId && !seen.has(link.sourceDetailingJobId)) {
          seen.add(link.sourceDetailingJobId);
          detailingIds.push(link.sourceDetailingJobId);
        }
      }
    }
    const out: AssignmentCard[] = [];

    // ── Completed history (?completed=1) ──────────────────────────────────
    // Detailing jobs only — breakdown cases are skipped entirely.
    const completedOnly =
      new URL(request.url).searchParams.get('completed') === '1';
    if (completedOnly) {
      // The active id list excludes COMPLETED dispatches — the completed tab
      // needs them (a submitted job marks its dispatch COMPLETED), so build
      // its own list dropping only CANCELLED.
      let completedIds: string[] | null = null;
      if (!isAdmin) {
        const doneDispatches = await db.mobileDispatch.findMany({
          where: { mobileUserId: mobileUser.id, status: { not: 'CANCELLED' } },
          select: { caseType: true, caseId: true },
        });
        completedIds = doneDispatches.flatMap((d) =>
          d.caseType === 'DETAILING' ? [d.caseId] : [],
        );
        // Breakdown dispatches grant their source detailing job here too —
        // a finished Recoveries Form job must stay loadable from history.
        const doneBreakdownIds = doneDispatches.flatMap((d) =>
          d.caseType === 'BREAKDOWN' || d.caseType === 'ACCIDENT' ? [d.caseId] : [],
        );
        if (doneBreakdownIds.length > 0) {
          const sourceLinks = await db.breakdownCase.findMany({
            where: { id: { in: doneBreakdownIds }, sourceDetailingJobId: { not: null } },
            select: { sourceDetailingJobId: true },
          });
          const seenDone = new Set(completedIds);
          for (const link of sourceLinks) {
            if (link.sourceDetailingJobId && !seenDone.has(link.sourceDetailingJobId)) {
              seenDone.add(link.sourceDetailingJobId);
              completedIds.push(link.sourceDetailingJobId);
            }
          }
        }
      }

      const pool = await getReadPool();
      const req = pool.request();
      const filter = detailingIdFilter(req, completedIds);
      const result = await req.query(
        `SELECT TOP 100 ${DETAILING_COLUMNS}
         FROM fc_detailing_jobs j
         LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = j.replacement_vehicle
         ${VEHICLE_FLEET_JOIN}
         ${CUSTODY_APPLY}
         WHERE j.status = 'COMPLETED'${filter}
         ORDER BY j.updated_at DESC`,
      );
      for (const j of result.recordset as Record<string, unknown>[]) {
        const card = mapDetailingRow(j, mobileUser.fullName, mobileUser.email, 'completed');
        out.push(...expandCompletedVisits(card, j, mobileUser.fullName, mobileUser.email));
      }

      // Also surface OPEN jobs where THIS CCR already completed at least one
      // of their workshop visits — that visit belongs in their history even
      // while the job stays open (for other CCRs, or their own next visit).
      const openReq = pool.request();
      const openFilter = detailingIdFilter(openReq, completedIds);
      const openResult = await openReq.query(
        `SELECT TOP 200 ${DETAILING_COLUMNS}
         FROM fc_detailing_jobs j
         LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = j.replacement_vehicle
         ${VEHICLE_FLEET_JOIN}
         ${CUSTODY_APPLY}
         WHERE (j.status IS NULL OR j.status NOT IN ('COMPLETED', 'CANCELLED'))
           AND j.workshop_scopes IS NOT NULL${openFilter}
         ORDER BY j.updated_at DESC`,
      );
      for (const j of openResult.recordset as Record<string, unknown>[]) {
        const card = mapDetailingRow(j, mobileUser.fullName, mobileUser.email, 'completed');
        if (card.workshopPairs.some((p) => p.mine && p.completed)) {
          out.push(...expandCompletedVisits(card, j, mobileUser.fullName, mobileUser.email));
        }
      }

      // Newest first across both sources (whole-job + scope-only completions).
      out.sort((a, b) => {
        const at = a.type === 'DETAILING' ? a.completedAt ?? '' : '';
        const bt = b.type === 'DETAILING' ? b.completedAt ?? '' : '';
        return bt.localeCompare(at);
      });

      await enrichJobRefs(pool, out);
      stampAssignedDetailNos(out);
      return NextResponse.json({ success: true, data: out }, {
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    // ── 1. All OPEN breakdown / accident cases (shared pool) ─────────────
    const cases = await db.breakdownCase.findMany({
      where: { status: 'OPEN' },
      orderBy: { reportedAt: 'desc' },
      take: 200,
      include: {
        vehicle: { select: { vehicleNumber: true, model: true, cceOwner: true } },
      },
    });
    // CCE-entered SRT form payloads (fc_breakdown_prefills) — served with each
    // breakdown card so the mobile form opens pre-completed with what the CCE
    // keyed in on the Recoveries page before sending the runner link.
    const prefillByCase = new Map<string, Record<string, unknown>>();
    if (cases.length > 0) {
      const prefillPool = await getReadPool();
      const prefillReq = prefillPool.request();
      const inList = cases.map((c, i) => {
        prefillReq.input(`pc${i}`, sql.NVarChar(100), c.id);
        return `@pc${i}`;
      });
      const prefillRows = await prefillReq.query(
        `SELECT breakdown_case_id, payload FROM fc_breakdown_prefills WHERE breakdown_case_id IN (${inList.join(', ')})`,
      );
      for (const r of prefillRows.recordset as { breakdown_case_id: string; payload: string }[]) {
        try {
          prefillByCase.set(r.breakdown_case_id, JSON.parse(r.payload));
        } catch {
          // Corrupt payload — skip; the runner still gets the case-level prefill.
        }
      }
    }

    for (const c of cases) {
      // category: ACCIDENT if incident_type is ACCIDENT, otherwise BREAKDOWN
      // (covers BREAKDOWN explicit + legacy NULL incidentType rows).
      const category: 'ACCIDENT' | 'BREAKDOWN' =
        c.incidentType === 'ACCIDENT' ? 'ACCIDENT' : 'BREAKDOWN';
      out.push({
        type: 'BREAKDOWN',
        category,
        id: c.id,
        vehicleNumber: c.vehicle?.vehicleNumber ?? '—',
        vehicleModel: c.vehicle?.model ?? '',
        status: c.status,
        severity: c.severity,
        urgency: c.urgency,
        summary: c.summary,
        // No fallback — cceOwner is a staff name, not a place; leave blank
        // until someone records the actual location.
        location: c.location ?? '',
        customerName: c.customerName,
        customerPhone: c.customerPhone,
        incidentType: c.incidentType,
        towRequired: c.towRequired,
        reportedAt: c.reportedAt.toISOString(),
        appointmentAt: c.appointmentAt ? c.appointmentAt.toISOString() : null,
        jobRef: null,
        prefill: prefillByCase.get(c.id) ?? null,
        mine: isAdmin || myBreakdownIds.has(c.id),
      });
    }

    // ── 2. All OPEN detailing jobs (anything not COMPLETED) ──────────────
    // Read fc_detailing_jobs directly — the dispatch link is irrelevant now
    // that runners share one queue. Both detailingJobId and dispatchId are
    // optional on the report endpoint, so dispatchId can be left blank.
    const pool = await getReadPool();
    const req = pool.request();
    const filter = detailingIdFilter(req, detailingIds);
    const result = await req.query(
      `SELECT TOP 200 ${DETAILING_COLUMNS}
       FROM fc_detailing_jobs j
       LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = j.replacement_vehicle
         ${VEHICLE_FLEET_JOIN}
       ${CUSTODY_APPLY}
       WHERE (j.status IS NULL OR j.status NOT IN ('COMPLETED', 'CANCELLED', 'FAILED'))${filter}
       ORDER BY j.job_date DESC`,
    );

    for (const j of result.recordset as Record<string, unknown>[]) {
      const card = mapDetailingRow(j, mobileUser.fullName, mobileUser.email);
      // This CCR finished every pair assigned to them — their work here is
      // done, so the job leaves their active queue (it stays open on the
      // planner until all pairs complete and the report is submitted).
      if (card.assignedPairSeq != null && card.assignedScopeCompleted) continue;
      // Stale dispatch: the planner reassigned every attributed pair to other
      // CCRs and neither pick-up-by nor attended-by names this caller — their
      // DISPATCHED row still grants access, but the job is no longer theirs.
      // Admins keep the full view.
      if (!isAdmin && !isStillInvolved(card, mobileUser.fullName)) continue;
      out.push(card);
    }

    const openRentalCards = out.filter(
      (c): c is DetailingCard => c.type === 'DETAILING' && c.isOpenRental && Boolean(c.vehicleNumber),
    );
    if (openRentalCards.length > 0) {
      const closedHandoffs = await getVehiclesWithClosedOpenRentalHandoff(
        openRentalCards.map((c) => c.vehicleNumber as string),
      );
      if (closedHandoffs.size > 0) {
        const filtered = out.filter((c) => {
          if (c.type !== 'DETAILING' || !c.isOpenRental || !c.vehicleNumber) return true;
          return !closedHandoffs.has(c.vehicleNumber.toUpperCase());
        });
        out.length = 0;
        out.push(...filtered);
      }
    }

    // ── 3. Enrich each card with its job ref from fc_runner_tokens ─────────
    await enrichJobRefs(pool, out);
    stampAssignedDetailNos(out);

    return NextResponse.json({ success: true, data: out }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('[mobile-assignments] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load assignments' },
      { status: 500 },
    );
  }
}
