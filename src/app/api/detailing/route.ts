import { agreementColumnsReady } from '@/server/detailing/agreementColumns';
import { agreementBody, agreementFields, bindAgreement, decideAgreement, prepareAgreementPatch } from '@/server/detailing/agreementWrite';
import { onJobAgreementChanged } from '@/server/detailing/agreementHooks';
import { maximoDbState } from '@/lib/maximoDb';
import { jobTextError } from '@/lib/plainText';
import { rolesOf } from '@/types/auth';
import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';
import { logPatchAudit, logActionAudit } from '@/server/audit';
import { recordFailedVisit, newFailureEntries } from '@/server/claims/failedVisitClaim';
import { requirePrincipalAction } from '@/server/accessControl';
import { filterEditableFields, canEditField, canViewModule, canCreateInModule } from '@/server/fieldPermissions';
import { syncDetailingToWorkshop } from '@/server/sync/detailingToWorkshop';
import { releaseToVendor } from '@/server/vendorPortal/release';
import { pushDetailingAdded } from '@/server/events';
import { parsePhotoUrls } from '@/server/detailingPhotos';
import { parseChecklistPhotos } from '@/lib/detailingChecklist';
import { unionDetailingAttachmentUrls } from '@/lib/detailingAttachments';
import { recordGeocodedPing } from '@/server/geocode';
import { recordJobMove } from '@/server/detailing/carryForward';
import { SLOT_ORDER_BY, slotOrderOnMoveClause } from '@/server/detailing/slotOrder';
import { READY_RETURN_SECTION_WHERE, laneRankOnMoveClause } from '@/server/detailing/laneOrder';
import { ensureLaneRankColumn } from '@/server/detailing/laneRankColumn';
import { keepServerDepartStamps } from '@/server/claims/earlyJobStamps';
import { autoTagAfterSave } from '@/server/claims/earlyJobTagging';
import { normalizeWorkshopScopes, withPairSeqs } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { LEGACY_RENTAL_SLOT, OPEN_RENTAL_SLOT, RENTAL_SECTION_SLOTS } from '@/lib/rentalState';
import { DUPLICATE_COPY_COLUMNS, duplicateDate, isDuplicateTarget, loadDuplicateSource } from '@/server/detailing/duplicateJob';
import { ensureJobActionsTable, recordJobAction, resolveActorName } from '@/server/detailing/jobActions';
import { getEffectiveSlotLimits } from '@/server/detailing/slotCapacity';
import { isPastCutoff, SLOT_CUTOFFS_MIN } from '@/server/detailing/slotCutoff';
import { bookedBySlot } from '@/app/(dashboard)/command-center/_lib/boardCounts';
import { replicateBreakdownLaneJob } from '@/server/detailing/breakdownReplication';
import { nextJobRef } from '@/server/detailing/jobRef';
import { newDetailingJobId } from '@/server/detailing/jobId';
import { getDisplayNamesByEmail, resolveName, type NameByEmail } from '@/server/detailing/displayNames';
import { addsCcrAssignment, needsReplacementBeforeCcr, REPLACEMENT_REQUIRED_ERROR } from '@/lib/replacementGate';
import { dispatchedJobPlates } from '@/lib/accidents/dispatchPlates';
import {
  BOOKING_CLEAR, guardBooking, holdResponseExtra, recordBookingOverride, type BookingGuard,
} from '@/server/accidents/bookingHold';
import { guardReplacementPlateChange } from '@/server/accidents/jobReplacementGuard';
import { openRentalDeliveryPlate } from '@/lib/preopen/deliveryPlate';
import {
  guardPreOpen, preOpenResponseExtra, recordPreOpenOverride, recordPreOpenWarning,
} from '@/server/preopen/guard';

/** Untimed rail lanes that stay visible on every board from their job_date
 *  onward (see the GET condition below). WAITLIST is absent on purpose — it is
 *  served date-less by /api/detailing/waitlist, not through `slots`.
 *  The rental section's lanes (Open Rental, Close Rental, Safekeeping, and
 *  the pre-split RETURNS) all carry over — see @/lib/rentalState. */
const CROSS_DAY_SLOTS = [...RENTAL_SECTION_SLOTS, 'TEST_DRIVE', 'BREAKDOWN'] as const;

/** Inlined into SQL — a constant literal list, never user input. */
const CROSS_DAY_SLOT_LIST = CROSS_DAY_SLOTS.map((s) => `'${s}'`).join(', ');

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'detailing'))) {
      return NextResponse.json({ success: false, error: 'No permission to view Command Center jobs' }, { status: 403 });
    }

    const url = new URL(request.url);
    // Single-job lookup for surfaces that expand a job outside the day board —
    // the Breakdown Jobs panel, whose rows point at a source detailing job that
    // may sit on any date. Same auth as the board read above.
    const jobId = url.searchParams.get('id');
    if (jobId) {
      const job = await loadJobById(jobId);
      if (!job) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
      return NextResponse.json({ success: true, data: job });
    }

    const date = url.searchParams.get('date') || todaySg();
    const pic = url.searchParams.get('pic') || '';
    const search = url.searchParams.get('q') || '';

    const pool = await getReadPool();
    const req = pool.request();
    req.input('date', sql.VarChar(10), date);

    // Command Center hides jobs marked COMPLETED (they move to the
    // "Job Completed" module), READY_RETURN (they sit in the planner's
    // Ready To Return Vehicles section instead of a slot panel) and
    // CANCELLED (removed from the board; slot capacity freed).
    // The untimed rail lanes (rental section / TEST_DRIVE) follow the
    // Wait List's cross-day logic: an open job keeps appearing on every board
    // from its job_date onward until it completes/cancels or moves to a timed
    // slot. They carry no appointment time, so pinning them to a single board
    // would hide work that is still outstanding.
    const conditions = [
      `(job_date = @date OR (time_slot IN (${CROSS_DAY_SLOT_LIST}) AND job_date <= @date))`,
      "(status IS NULL OR status NOT IN ('COMPLETED', 'READY_RETURN', 'CANCELLED'))",
    ];
    let pi = 0;
    if (pic) { req.input(`pic${pi}`, sql.VarChar(100), `%${pic}%`); conditions.push(`job_pic LIKE @pic${pi}`); pi++; }
    if (search) { req.input(`q${pi}`, sql.VarChar(100), `%${search}%`); conditions.push(`(vehicle_number LIKE @q${pi} OR company LIKE @q${pi} OR job_scope LIKE @q${pi} OR username LIKE @q${pi} OR detail_id LIKE @q${pi})`); }

    const result = await req.query(`
      SELECT j.*,
        ISNULL((
          SELECT COUNT(*) FROM fc_runner_tokens t
          WHERE t.job_id = j.id
            AND t.revoked_at IS NULL
            AND t.expires_at > GETDATE()
        ), 0) AS active_runner_count,
        (
          SELECT TOP 1 job_ref FROM fc_runner_tokens t
          WHERE t.job_id = j.id AND t.job_ref IS NOT NULL
          ORDER BY t.created_at DESC
        ) AS latest_job_ref,
        ISNULL((
          SELECT COUNT(*) FROM fc_detailing_job_moves m
          WHERE m.job_id = j.id AND m.reason = 'CARRY_FORWARD'
        ), 0) AS carried_count,
        (
          SELECT CONVERT(varchar(10), MIN(m.from_date), 23) FROM fc_detailing_job_moves m
          WHERE m.job_id = j.id AND m.reason = 'CARRY_FORWARD'
        ) AS carried_from_date
      FROM fc_detailing_jobs j
      WHERE ${conditions.join(' AND ')}
      ORDER BY
        CASE j.time_slot
          WHEN '0930' THEN 1 WHEN '1130' THEN 2 WHEN '1330' THEN 3
          WHEN 'OPEN_RENTAL' THEN 4 WHEN 'CLOSE_RENTAL' THEN 4 WHEN 'SAFEKEEPING' THEN 4 WHEN 'RETURNS' THEN 4
          WHEN 'TEST_DRIVE' THEN 5 WHEN 'WAITLIST' THEN 6 ELSE 7
        END,
        ${SLOT_ORDER_BY}
    `);

    // Current display names, so a rename in Settings shows on the board
    // instead of the snapshot stored on each pair at dispatch time.
    const names = await getDisplayNamesByEmail();

    // Group by time_slot
    const slots: Record<string, Record<string, unknown>[]> = {
      '0930': [], '1130': [], '1330': [],
      OPEN_RENTAL: [], CLOSE_RENTAL: [], SAFEKEEPING: [],
      TEST_DRIVE: [], WAITLIST: [], BREAKDOWN: [],
    };
    for (const r of result.recordset) {
      const slot = r.time_slot || '0930';
      if (!slots[slot]) slots[slot] = [];
      slots[slot].push(mapJobRow(r, names));
    }

    // Ghost rows — jobs that were scheduled on THIS date but got carried
    // forward. Shown greyed in their original slot so past boards stay
    // truthful without double-counting capacity anywhere.
    const ghostResult = await pool.request()
      .input('date', sql.VarChar(10), date)
      .query(`
        SELECT m.job_id, m.from_slot, CONVERT(varchar(10), m.to_date, 23) AS to_date,
               j.vehicle_number, j.vehicle_model, j.company, j.job_scope, j.job_pic
        FROM fc_detailing_job_moves m
        JOIN fc_detailing_jobs j ON j.id = m.job_id
        WHERE m.from_date = @date AND m.reason = 'CARRY_FORWARD'
        ORDER BY m.created_at
      `);
    const ghosts = ghostResult.recordset.map((r: Record<string, unknown>) => ({
      id: r.job_id,
      slot: r.from_slot,
      movedToDate: r.to_date,
      vehicleNumber: r.vehicle_number,
      vehicleModel: r.vehicle_model,
      company: r.company,
      jobScope: r.job_scope,
      jobPic: r.job_pic,
    }));

    // Ready To Return — vehicles flagged ready, plus the ones returned TODAY
    // (hidden from the slot panels above; surfaced in their own section).
    // Same-day COMPLETED rows stay so the CCE can review the day's returns and
    // reopen from the row; they clear the next day. /job-completed is the
    // searchable archive across all dates.
    // Full row shape (same mapper as the slot panels) so the section's rows
    // expand into the same job-detail panel.
    const returnedResult = await pool.request()
      .input('date', sql.VarChar(10), date)
      .query(`
        SELECT TOP 100 j.*,
          ISNULL((
            SELECT COUNT(*) FROM fc_runner_tokens t
            WHERE t.job_id = j.id
              AND t.revoked_at IS NULL
              AND t.expires_at > GETDATE()
          ), 0) AS active_runner_count,
          (
            SELECT TOP 1 job_ref FROM fc_runner_tokens t
            WHERE t.job_id = j.id AND t.job_ref IS NOT NULL
            ORDER BY t.created_at DESC
          ) AS latest_job_ref
        FROM fc_detailing_jobs j
        WHERE ${READY_RETURN_SECTION_WHERE}
        ORDER BY j.updated_at DESC
      `);
    const returned = returnedResult.recordset.map((r: Record<string, unknown>) => ({
      ...mapJobRow(r, names),
      timeSlot: r.time_slot,
      completedBy: r.completed_by ?? r.attended_by ?? null,
      completedAt: r.updated_at,
      readyReturnAt: r.ready_return_at ?? null,
    }));

    // Cancelled backlog — the planner's right rail keeps cancelled jobs
    // reachable so a CCE can reopen one back onto the Wait List. Deliberately
    // a SEPARATE bucket, never merged into `slots`: the board, the slot
    // panels and slot capacity all treat CANCELLED as gone.
    // Window: the board date and the 30 days before it. Cancelling does not
    // move job_date, so a job cancelled yesterday would otherwise vanish from
    // today's rail the moment the board rolls over.
    // Who/when comes from the audit trail; the reason is the JOB_CANCELLED
    // history row the Cancel dialog records (jobs cancelled before that dialog
    // shipped have none — the rail falls back to the job's own remarks).
    await ensureJobActionsTable();
    const cancelledResult = await pool.request()
      .input('date', sql.VarChar(10), date)
      .query(`
        SELECT TOP 100 j.id, j.vehicle_number, j.company, j.job_scope, j.remarks, j.job_pic,
               CONVERT(varchar(10), j.job_date, 23) AS job_date, j.time_slot, j.updated_at,
               ca.user_name AS cancelled_by, ca.created_at AS cancelled_at,
               cu.full_name AS cancelled_by_name,
               cr.reason AS cancelled_reason
        FROM fc_detailing_jobs j
        OUTER APPLY (
          SELECT TOP 1 a.user_name, a.user_email, a.user_id, a.created_at
          FROM fc_audit_log a
          WHERE a.record_table = 'fc_detailing_jobs' AND a.record_id = j.id
            AND a.field_name = 'status' AND a.new_value = 'CANCELLED'
          ORDER BY a.created_at DESC
        ) ca
        -- Read-time name: the audit row stores the actor's id / email (and a
        -- name snapshot); show the user's current display name.
        OUTER APPLY (
          SELECT TOP 1 u.full_name
          FROM users u
          WHERE u.id = TRY_CONVERT(int, CONVERT(nvarchar(64), ca.user_id))
             OR u.email = ca.user_email
             OR u.email = ca.user_name
          ORDER BY CASE WHEN u.id = TRY_CONVERT(int, CONVERT(nvarchar(64), ca.user_id)) THEN 0 ELSE 1 END
        ) cu
        OUTER APPLY (
          SELECT TOP 1 x.reason
          FROM fc_detailing_job_actions x
          WHERE x.job_id = j.id AND x.action = 'JOB_CANCELLED'
          ORDER BY x.created_at DESC
        ) cr
        WHERE j.status = 'CANCELLED'
          AND j.job_date <= @date
          AND j.job_date >= DATEADD(day, -30, CAST(@date AS date))
        ORDER BY COALESCE(ca.created_at, j.updated_at) DESC
      `);
    const cancelled = cancelledResult.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicleNumber: r.vehicle_number,
      company: r.company,
      jobScope: r.job_scope,
      remarks: r.remarks ?? null,
      jobDate: r.job_date,
      timeSlot: r.time_slot ?? null,
      cancelledBy: r.cancelled_by ?? null,
      // Additive: current display name of the canceller (falls back to the
      // stored snapshot when no user row matches).
      cancelledByName: r.cancelled_by_name ?? r.cancelled_by ?? null,
      jobPic: r.job_pic ?? null,
      cancelledAt: r.cancelled_at ?? r.updated_at ?? null,
      cancelledReason: r.cancelled_reason ?? null,
    }));

    // Get day summary
    const summaryResult = await pool.request()
      .input('date', sql.VarChar(10), date)
      .query(`
        SELECT
          SUM(CASE WHEN status IS NULL OR status <> 'CANCELLED' THEN 1 ELSE 0 END) AS total,
          COUNT(DISTINCT job_pic) AS picCount,
          SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
          SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled
        FROM fc_detailing_jobs WHERE job_date = @date
      `);
    // Day total follows the shared counting rule (boardCounts): a cancelled
    // job left the board, so it is not a job of the day — same number the
    // calendar shows for this date. `cancelled` rides alongside.
    const summaryRow = summaryResult.recordset[0] ?? {};
    const summary = {
      total: Number(summaryRow.total ?? 0),
      picCount: Number(summaryRow.picCount ?? 0),
      completed: Number(summaryRow.completed ?? 0),
      cancelled: Number(summaryRow.cancelled ?? 0),
    };

    // Booked per lane — unfiltered by PIC/search, every non-cancelled job
    // dated today. The same rule the create guard uses before it diverts a
    // job to the Wait List, so the capacity readouts match it.
    const bookedResult = await pool.request()
      .input('date', sql.VarChar(10), date)
      .query(`
        SELECT time_slot, status, COUNT(*) AS cnt
        FROM fc_detailing_jobs WHERE job_date = @date
        GROUP BY time_slot, status
      `);
    const slotBooked = bookedBySlot(
      (bookedResult.recordset ?? []).map((r: Record<string, unknown>) => ({
        timeSlot: r.time_slot as string | null,
        status: r.status as string | null,
        count: Number(r.cnt ?? 0),
      })),
    );

    // Get PIC list for filter
    const picResult = await pool.request()
      .input('date', sql.VarChar(10), date)
      .query(`SELECT DISTINCT job_pic FROM fc_detailing_jobs WHERE job_date = @date AND job_pic IS NOT NULL ORDER BY job_pic`);
    const pics = picResult.recordset.map((r: Record<string, unknown>) => r.job_pic);

    return NextResponse.json({
      success: true,
      data: { date, slots, summary, slotBooked, pics, returned, ghosts, cancelled },
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

// PATCH — update any field on a detailing job
/** Edits that can change whether a job is an Early Job (Job Time <= 09:15, R1, R6). */
const EARLY_JOB_FIELDS = ['jobTime', 'jobDate', 'timeSlot', 'status'] as const;

const EDITABLE_FIELDS: Record<string, string> = {
  jobType: 'job_type', pitstopOrderId: 'pitstop_order_id', jobPic: 'job_pic',
  username: 'username', contactNumber: 'contact_number', vehicleNumber: 'vehicle_number',
  agreementNo: 'agreement_no',
  vehicleModel: 'vehicle_model', replacementVehicle: 'replacement_vehicle',
  replacementVehicleModel: 'replacement_vehicle_model', backToBack: 'back_to_back',
  company: 'company', address: 'address', jobTime: 'job_time', jobScope: 'job_scope',
  sendToWorkshop: 'send_to_workshop', pickUpBy: 'pick_up_by', retBy: 'ret_by',
  remarks: 'remarks', vehReplRemarks: 'veh_repl_remarks',
  rplVehLocation: 'rpl_veh_location', userEmail: 'user_email',
  detailId: 'detail_id', jobTiming: 'job_timing', status: 'status',
  jobDate: 'job_date', timeSlot: 'time_slot', taskStatus: 'task_status',
  workshopScopes: 'workshop_scopes',
};

/** Free text, but bounded to the column width (NVARCHAR(500)) so an
 *  over-long paste fails at the boundary instead of truncating in SQL. */
const VEH_REPL_REMARKS = z.string().max(500, 'Veh Repl Remarks must be 500 characters or fewer');

/** Validate `vehReplRemarks` in place; returns an error message or null. */
function checkVehReplRemarks(fields: Record<string, unknown>): string | null {
  if (!('vehReplRemarks' in fields) || fields.vehReplRemarks == null) return null;
  const parsed = VEH_REPL_REMARKS.safeParse(String(fields.vehReplRemarks));
  if (!parsed.success) return parsed.error.issues[0].message;
  fields.vehReplRemarks = parsed.data;
  return null;
}

/** One job in the board's row shape, plus the date/slot it currently sits in —
 *  the detail panel's reschedule controls need both, and a caller looking a job
 *  up by id has no board date to fall back on. Null when the id is unknown. */
async function loadJobById(
  id: string,
): Promise<{ job: Record<string, unknown>; jobDate: string; timeSlot: string } | null> {
  const pool = await getReadPool();
  const result = await pool.request()
    .input('id', sql.VarChar(100), id)
    .query(`
      SELECT TOP 1 j.*,
        CONVERT(varchar(10), j.job_date, 23) AS job_date_iso,
        ISNULL((
          SELECT COUNT(*) FROM fc_runner_tokens t
          WHERE t.job_id = j.id
            AND t.revoked_at IS NULL
            AND t.expires_at > GETDATE()
        ), 0) AS active_runner_count,
        (
          SELECT TOP 1 job_ref FROM fc_runner_tokens t
          WHERE t.job_id = j.id AND t.job_ref IS NOT NULL
          ORDER BY t.created_at DESC
        ) AS latest_job_ref,
        ISNULL((
          SELECT COUNT(*) FROM fc_detailing_job_moves m
          WHERE m.job_id = j.id AND m.reason = 'CARRY_FORWARD'
        ), 0) AS carried_count,
        (
          SELECT CONVERT(varchar(10), MIN(m.from_date), 23) FROM fc_detailing_job_moves m
          WHERE m.job_id = j.id AND m.reason = 'CARRY_FORWARD'
        ) AS carried_from_date
      FROM fc_detailing_jobs j
      WHERE j.id = @id
    `);

  const row = result.recordset[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    job: mapJobRow(row, await getDisplayNamesByEmail()),
    jobDate: String(row.job_date_iso ?? ''),
    timeSlot: String(row.time_slot ?? ''),
  };
}

/** Map one fc_detailing_jobs row (+ runner/carry subquery columns) to the
 *  DetailingJob API shape. Shared by the slot panels and the returned list. */
function mapJobRow(
  r: Record<string, unknown>,
  names?: NameByEmail,
): Record<string, unknown> {
  const pairs = parseWorkshopScopes(r.workshop_scopes) ?? [];
  return {
    id: r.id, sn: r.sn, jobType: r.job_type, pitstopOrderId: r.pitstop_order_id,
    jobPic: r.job_pic, username: r.username, contactNumber: r.contact_number,
    vehicleNumber: r.vehicle_number, vehicleModel: r.vehicle_model,
    ...agreementFields(r), agreementLookupConfigured: maximoDbState().kind === 'ready',
    replacementVehicle: r.replacement_vehicle, replacementVehicleModel: r.replacement_vehicle_model,
    replacementDecision: r.replacement_decision ?? null,
    // CCE-set section run order; absent until the lane_rank column exists.
    laneRank: typeof r.lane_rank === 'number' ? r.lane_rank : null,
    backToBack: r.back_to_back, company: r.company, address: r.address,
    jobTime: r.job_time, jobScope: r.job_scope, sendToWorkshop: r.send_to_workshop,
    // The pair's `ccr` is a name snapshot taken at dispatch; `ccrEmail` is the
    // stable key. Show the CURRENT name so renaming someone in Settings is
    // reflected on the board instead of leaving the old spelling behind.
    workshopScopes: names
      ? pairs.map((p) => (p.ccrEmail ? { ...p, ccr: resolveName(names, p.ccrEmail, p.ccr) } : p))
      : pairs,
    pickUpBy: r.pick_up_by, retBy: r.ret_by, remarks: r.remarks,
    vehReplRemarks: r.veh_repl_remarks ?? null,
    actionTaken: r.action_taken ?? null,
    // Union photo_urls + visit + checklist (incl. replacement) so older rows
    // that only tagged replacement in checklist_photos still show on the grid.
    photoUrls: unionDetailingAttachmentUrls({
      photoUrls: parsePhotoUrls(r.photo_urls),
      checklistPhotos: parseChecklistPhotos(r.checklist_photos),
      visitPhotoLists: pairs.map((p) => p.photos),
    }),
    checklistPhotos: parseChecklistPhotos(r.checklist_photos),
    attendedBy: r.attended_by ?? null,
    // Latest odometer reading keyed in on the mobile Start sheet.
    currentMileage: typeof r.current_mileage === 'number' ? r.current_mileage : null,
    currentMileageAt: r.current_mileage_at ?? null,
    currentMileageBy: r.current_mileage_by ?? null,
    rplVehLocation: r.rpl_veh_location, userEmail: r.user_email,
    detailId: r.detail_id, detailLink: r.detail_link,
    jobTiming: r.job_timing, jobCreationDate: r.job_creation_date,
    dateOfActualDetail: r.date_of_actual_detail, status: r.status,
    taskStatus: r.task_status || '',
    activeRunnerCount: Number(r.active_runner_count ?? 0),
    latestJobRef: r.latest_job_ref ?? null,
    carriedCount: Number(r.carried_count ?? 0),
    carriedFromDate: r.carried_from_date ?? null,
  };
}

/** Parse + validate the Workshop/Job Scope pairs JSON. Returns the normalized
 *  array, or null when the payload is invalid. */
interface WorkshopFailureJson {
  ccr?: string;
  ccrEmail?: string;
  at: string;
  startedAt?: string;
  reason?: string;
}

interface WorkshopScopePairJson {
  workshop: string;
  scope: string;
  /** Stable visit number (the NN in the mobile `{jobRef}-NN` job number).
   *  Stamped here for every pair so it survives the assign write-back, which
   *  moves the dispatched pair to the front of the array. */
  seq?: number;
  ccr?: string;
  ccrEmail?: string;
  unsuccessful?: boolean;
  completed?: boolean;
  failures?: WorkshopFailureJson[];
  /** Mobile Start Job stamp for this visit (ISO) — preserved through planner
   *  edits; written by /api/mobile/assignments/[id]/start. */
  startedAt?: string;
  startedBy?: string;
  /** Mobile Depart stamp (Early Job) — preserved through planner edits;
   *  written by /api/mobile/assignments/[id]/depart. */
  departedAt?: string;
  departedBy?: string;
  departReportedAt?: string;
  /** Dispatch + collection + completion stamps for the visit (ISO) —
   *  preserved through planner edits. */
  dispatchedAt?: string;
  collectedAt?: string;
  collectedBy?: string;
  completedAt?: string;
  /** Vehicle handed back on this visit (mobile Return) — preserved through
   *  planner edits; written by /api/mobile/assignments/[id]/return. */
  returnedAt?: string;
  returnedBy?: string;
  /** Replacement declared to stay with the customer on this visit (mobile
   *  Return / Completed Job) — preserved through planner edits. */
  replacementKeptAt?: string;
  replacementKeptBy?: string;
  /** Photos captured on this visit (/uploads/ paths only — stored XSS guard). */
  photos?: string[];
  /** Per-photo capture timestamp (ISO), keyed by URL. */
  photosAt?: Record<string, string>;
}

/** Validate the append-only failure log: accept the `failures` array (max 20
 *  entries; each needs a parseable `at` ≤40 chars and an optional `ccr` ≤100),
 *  dropping invalid entries. Also fold a legacy `{failedCcr, failedAt}` pair
 *  into a single entry so old optimistic payloads don't lose their record. */
function parseFailures(rec: Record<string, unknown>): WorkshopFailureJson[] {
  const out: WorkshopFailureJson[] = [];
  const raw = rec.failures;
  if (Array.isArray(raw)) {
    for (const f of raw.slice(0, 20)) {
      if (typeof f !== 'object' || f === null) continue;
      const fr = f as Record<string, unknown>;
      const at = String(fr.at ?? '').trim().slice(0, 40);
      if (!at || Number.isNaN(new Date(at).getTime())) continue;
      const ccr = String(fr.ccr ?? '').trim().slice(0, 100);
      const ccrEmail = String(fr.ccrEmail ?? '').trim().toLowerCase().slice(0, 255);
      const reason = String(fr.reason ?? '').trim().slice(0, 400);
      const startedAt = String(fr.startedAt ?? '').trim().slice(0, 40);
      const validStart = startedAt && !Number.isNaN(new Date(startedAt).getTime());
      out.push({
        ...(ccr ? { ccr } : {}),
        ...(ccrEmail ? { ccrEmail } : {}),
        at,
        ...(validStart ? { startedAt } : {}),
        ...(reason ? { reason } : {}),
      });
    }
    return out;
  }
  const failedAt = String(rec.failedAt ?? '').trim().slice(0, 40);
  if (failedAt && !Number.isNaN(new Date(failedAt).getTime())) {
    const failedCcr = String(rec.failedCcr ?? '').trim().slice(0, 100);
    out.push({ ...(failedCcr ? { ccr: failedCcr } : {}), at: failedAt });
  }
  return out;
}

/** Normalised (trimmed, lowercased) CCR e-mail of a pair; '' when unset. */
function pairEmail(p: WorkshopScopePairJson): string {
  return (p.ccrEmail ?? '').trim().toLowerCase();
}

function parseWorkshopScopes(raw: unknown): WorkshopScopePairJson[] | null {
  if (raw == null || raw === '') return [];
  let parsed: unknown;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length > 10) return null;
  const pairs: WorkshopScopePairJson[] = [];
  for (const p of parsed) {
    if (typeof p !== 'object' || p === null) return null;
    const rec = p as Record<string, unknown>;
    const workshop = String(rec.workshop ?? '').trim().slice(0, 255);
    const scope = String(rec.scope ?? '').trim().slice(0, 500);
    const ccr = String(rec.ccr ?? '').trim().slice(0, 100);
    const ccrEmail = String(rec.ccrEmail ?? '').trim().toLowerCase().slice(0, 255);
    const failures = parseFailures(rec);
    const unsuccessful = rec.unsuccessful === true;
    const completed = rec.completed === true;
    const isoOrEmpty = (v: unknown): string => {
      const s = String(v ?? '').trim().slice(0, 40);
      return s && !Number.isNaN(new Date(s).getTime()) ? s : '';
    };
    const startedAt = isoOrEmpty(rec.startedAt);
    const startedBy = String(rec.startedBy ?? '').trim().slice(0, 100);
    const departedAt = isoOrEmpty(rec.departedAt);
    const departedBy = String(rec.departedBy ?? '').trim().slice(0, 100);
    const departReportedAt = isoOrEmpty(rec.departReportedAt);
    const dispatchedAt = isoOrEmpty(rec.dispatchedAt);
    const collectedAt = isoOrEmpty(rec.collectedAt);
    const collectedBy = String(rec.collectedBy ?? '').trim().slice(0, 100);
    const completedAt = isoOrEmpty(rec.completedAt);
    const returnedAt = isoOrEmpty(rec.returnedAt);
    const returnedBy = String(rec.returnedBy ?? '').trim().slice(0, 100);
    const replacementKeptAt = isoOrEmpty(rec.replacementKeptAt);
    const replacementKeptBy = String(rec.replacementKeptBy ?? '').trim().slice(0, 100);
    // Visit number carried by the client (or a previous stamp). Kept as-is when
    // sane; withPairSeqs fills the blanks below.
    const seqRaw = Number(rec.seq);
    const seq = Number.isInteger(seqRaw) && seqRaw > 0 && seqRaw <= 99 ? seqRaw : undefined;
    // Visit photos: app-relative upload paths only (rendered as <img src> in
    // the dashboard — arbitrary URLs would be stored XSS).
    const photos = Array.isArray(rec.photos)
      ? (rec.photos as unknown[])
          .flatMap((u) => {
            if (typeof u !== 'string') return [];
            const trimmed = u.trim().slice(0, 500);
            return /^\/(api\/)?uploads\//.test(trimmed) ? [trimmed] : [];
          })
          .slice(0, 30)
      : [];
    // Per-photo timestamps — only entries whose key survived the photos
    // filter and whose value parses as a date.
    const photosAt: Record<string, string> = {};
    if (rec.photosAt && typeof rec.photosAt === 'object' && !Array.isArray(rec.photosAt)) {
      const photoSet = new Set(photos);
      for (const [k, v] of Object.entries(rec.photosAt as Record<string, unknown>)) {
        const at = isoOrEmpty(v);
        if (at && photoSet.has(k)) photosAt[k] = at;
      }
    }
    if (workshop || scope) {
      pairs.push({
        workshop,
        scope,
        ...(seq ? { seq } : {}),
        ...(ccr ? { ccr } : {}),
        ...(ccrEmail ? { ccrEmail } : {}),
        ...(unsuccessful ? { unsuccessful: true } : {}),
        ...(completed ? { completed: true } : {}),
        ...(failures.length ? { failures } : {}),
        ...(startedAt ? { startedAt } : {}),
        ...(startedBy ? { startedBy } : {}),
        ...(departedAt ? { departedAt } : {}),
        ...(departedBy ? { departedBy } : {}),
        ...(departReportedAt ? { departReportedAt } : {}),
        ...(dispatchedAt ? { dispatchedAt } : {}),
        ...(collectedAt ? { collectedAt } : {}),
        ...(collectedBy ? { collectedBy } : {}),
        ...(completedAt ? { completedAt } : {}),
        ...(returnedAt ? { returnedAt } : {}),
        ...(returnedBy ? { returnedBy } : {}),
        ...(replacementKeptAt ? { replacementKeptAt } : {}),
        ...(replacementKeptBy ? { replacementKeptBy } : {}),
        ...(photos.length ? { photos } : {}),
        ...(Object.keys(photosAt).length ? { photosAt } : {}),
      });
    }
  }
  // Stamp a stable visit number on every pair before it is persisted. Mobile
  // renders `{jobRef}-NN` from it; without the stamp the number tracked array
  // position, so the Ready-To-Return leg reset to -01 once it was dispatched
  // (the assign write-back moves the dispatched pair to the front).
  return withPairSeqs(pairs);
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json();
    const { id, ...rawFields } = body;
    const checkAgreement = ('agreementNo' in rawFields || 'vehicleNumber' in rawFields)
      && await agreementColumnsReady();
    if ('agreementNo' in rawFields && !checkAgreement) {
      return NextResponse.json({ success: false, error: 'Agreement is not switched on for this server yet.' }, { status: 409 });
    }
    if (!agreementBody.safeParse(rawFields).success) {
      return NextResponse.json({ success: false, error: 'Invalid agreement' }, { status: 400 });
    }
    const textError = jobTextError(rawFields);
    if (textError) return NextResponse.json({ success: false, error: textError }, { status: 400 });
    if (!id) return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });

    // The replacement Yes/No decision is an operational action — gated on the
    // same right as assigning a replacement vehicle, not a generic data-field
    // edit. Pull it out before the editable-field filter (which is deny-by-
    // default and would otherwise 403 every non-super_admin).
    const hasReplacementDecision = Object.prototype.hasOwnProperty.call(rawFields, 'replacementDecision');
    const replacementDecisionVal = hasReplacementDecision ? rawFields.replacementDecision : undefined;
    delete rawFields.replacementDecision;

    // Past-cutoff override (Promote dialog "Late slot") — request flags, not
    // job columns, so they never reach the editable-field filter.
    const overrideCutoff = rawFields.overrideCutoff === true;
    const overrideReason = typeof rawFields.overrideReason === 'string' ? rawFields.overrideReason.trim() : '';
    delete rawFields.overrideCutoff;
    delete rawFields.overrideReason;
    // Accident booking guard override — a request flag, never a column.
    const accidentHoldOverride: unknown = rawFields.accidentHoldOverride;
    delete rawFields.accidentHoldOverride;

    // Only three states are valid: '' / null (undecided), 'NONE' (no replacement
    // needed), 'NEEDED' (replacement needed, awaiting assign). Reject anything else.
    if (hasReplacementDecision) {
      const rd = replacementDecisionVal;
      const validDecision = rd == null || rd === '' || rd === 'NONE' || rd === 'NEEDED';
      if (!validDecision) {
        return NextResponse.json({ success: false, error: 'Invalid replacement decision' }, { status: 400 });
      }
    }

    // Filter fields by role permissions. Strict: ANY denied field rejects the
    // whole PATCH — a partial apply (e.g. Kanban drag sending status+timeSlot+
    // jobDate with only some granted) would flip part of the schedule and
    // strand the job on a board nobody can see.
    const { allowed: fields, denied } = await filterEditableFields(rolesOf(user), 'detailing', rawFields, EDITABLE_FIELDS);
    if (denied.length > 0) {
      return NextResponse.json({ success: false, error: `No permission to edit: ${denied.join(', ')}` }, { status: 403 });
    }

    let decisionAllowed = false;
    if (hasReplacementDecision) {
      decisionAllowed =
        rolesOf(user).includes('super_admin')
        || (await canEditField(rolesOf(user), 'detailing', 'replacementVehicle'));
      if (!decisionAllowed && Object.keys(fields).length === 0) {
        return NextResponse.json({ success: false, error: 'No permission to set replacement decision' }, { status: 403 });
      }
    }

    const pool = await getPool();

    // Strict cutoff enforcement — block promotions that would put a job on a
    // same-day slot the wall clock has already passed, unless a user holding
    // detailing::promote-past-cutoff overrides it with a reason (audited).
    let cutoffOverride: { slot: string; jobDate: string } | null = null;
    if (fields.timeSlot && SLOT_CUTOFFS_MIN[fields.timeSlot as string] != null) {
      let jobDate: string | undefined = fields.jobDate as string | undefined;
      if (!jobDate) {
        const cur = await pool.request()
          .input('rid', sql.VarChar(100), id)
          .query('SELECT job_date FROM fc_detailing_jobs WHERE id = @rid');
        jobDate = cur.recordset[0]?.job_date;
      }
      if (jobDate && isPastCutoff(fields.timeSlot as string, jobDate)) {
        const slot = fields.timeSlot as string;
        if (!overrideCutoff) {
          return NextResponse.json(
            { success: false, error: `Slot ${SLOT_LABELS[slot]} is past today's cutoff — pick a later slot or tomorrow.` },
            { status: 400 },
          );
        }
        if (!overrideReason) {
          return NextResponse.json({ success: false, error: 'A reason is required to promote past the cutoff.' }, { status: 400 });
        }
        if (overrideReason.length > OVERRIDE_REASON_MAX) {
          return NextResponse.json(
            { success: false, error: `Override reason must be ${OVERRIDE_REASON_MAX} characters or fewer.` },
            { status: 400 },
          );
        }
        try {
          await requirePrincipalAction(user, 'detailing', 'promote-past-cutoff', { legacyRoles: ['cce'] });
        } catch (err) {
          if (err instanceof AuthError) {
            return NextResponse.json({ success: false, error: 'No permission to promote past the cutoff' }, { status: err.status });
          }
          throw err;
        }
        cutoffOverride = { slot, jobDate };
      }
    }

    // replacement_vehicle must be a real plate (or empty to clear). Yes/No
    // flag words from the old sheet used to sneak in here and made the UI
    // treat the job as "assigned", hiding the Assign button.
    if ('replacementVehicle' in fields && fields.replacementVehicle != null) {
      const rv = String(fields.replacementVehicle).trim().toUpperCase();
      const PLACEHOLDERS = new Set(['YES', 'NO', 'Y', 'N', 'NA', 'N/A', 'NIL', '-', 'TBC', 'TBA']);
      if (rv !== '' && (PLACEHOLDERS.has(rv) || !/\d/.test(rv))) {
        return NextResponse.json(
          { success: false, error: 'Replacement vehicle must be a real plate number (or leave empty). Use the Assign button to pick from the pool.' },
          { status: 400 },
        );
      }
      fields.replacementVehicle = rv;
    }

    // Accident booking guard (flag-gated): a new or changed replacement plate
    // hands that vehicle to the customer — same rules + override as Add job.
    let holdGuard: BookingGuard = BOOKING_CLEAR;
    if (typeof fields.replacementVehicle === 'string' && fields.replacementVehicle) {
      holdGuard = await guardReplacementPlateChange(user, id, fields.replacementVehicle, accidentHoldOverride);
      if (!holdGuard.ok) return holdGuard.response;
    }

    const vehReplErr = checkVehReplRemarks(fields);
    if (vehReplErr) return NextResponse.json({ success: false, error: vehReplErr }, { status: 400 });

    // Workshop + Job Scope pairs: validate JSON and mirror into the legacy
    // single-value columns (first workshop; scopes joined) so the table
    // summary column, exports, and older consumers keep working.
    let removedCcrEmails: string[] = [];
    // Failure entries this save adds — each may earn the automatic $12
    // major job claim once the write lands (spec 2026-09-29).
    let addedFailures: ReturnType<typeof newFailureEntries> = [];
    if ('workshopScopes' in fields) {
      const parsedPairs = parseWorkshopScopes(fields.workshopScopes);
      if (parsedPairs === null) {
        return NextResponse.json({ success: false, error: 'Invalid workshop/job-scope entries' }, { status: 400 });
      }
      // A job whose replacement decision is YES holds every CCR handoff until
      // the replacement plate is actually on it. Only a FIRST assignment on a
      // visit is gated — plain scope edits on an already-dispatched pair pass.
      const gateRes = await pool.request()
        .input('gid', sql.VarChar(100), id)
        .query(`
          SELECT workshop_scopes, replacement_decision, replacement_vehicle, status
          FROM fc_detailing_jobs WHERE id = @gid
        `);
      const gateRow = gateRes.recordset[0];
      // The Depart stamp is server-owned: keep what is stored, ignore the client's.
      const pairs = keepServerDepartStamps(
        parsedPairs,
        parseWorkshopScopes(gateRow?.workshop_scopes ?? null) ?? [],
      );
      addedFailures = newFailureEntries(
        normalizeWorkshopScopes(gateRow?.workshop_scopes ?? null),
        normalizeWorkshopScopes(JSON.stringify(pairs)),
      );
      // CCR e-mails that vanish in this rewrite — a reassignment moved their
      // pair(s) to someone else. Their still-open dispatch rows are cancelled
      // after the UPDATE below, or the job lingers in the old CCR's queue.
      const newPairEmails = new Set(
        pairs.flatMap((p) => (pairEmail(p) ? [pairEmail(p)] : [])),
      );
      removedCcrEmails = [...new Set(
        (parseWorkshopScopes(gateRow?.workshop_scopes ?? null) ?? []).flatMap((p) => {
          const e = pairEmail(p);
          return e !== '' && !newPairEmails.has(e) ? [e] : [];
        }),
      )];
      if (gateRow && addsCcrAssignment(parseWorkshopScopes(gateRow.workshop_scopes) ?? [], pairs)) {
        // This PATCH may be setting the plate in the same call — honour it.
        const plate = 'replacementVehicle' in fields
          ? String(fields.replacementVehicle ?? '')
          : String(gateRow.replacement_vehicle ?? '');
        const decision = hasReplacementDecision && decisionAllowed
          ? String(replacementDecisionVal ?? '')
          : String(gateRow.replacement_decision ?? '');
        if (needsReplacementBeforeCcr(decision, plate)) {
          return NextResponse.json({ success: false, error: REPLACEMENT_REQUIRED_ERROR }, { status: 409 });
        }
        // Auto-advance: handing a scope to a CCR puts the job in progress.
        // Covers the first assignment (PENDING) and the next visit after a
        // CCR finished the previous one (WORKSHOP). Never overrides an
        // explicit status in the same PATCH or a manual/terminal status.
        const curStatus = String(gateRow.status ?? '').toUpperCase();
        if (!('status' in fields) && ['', 'PENDING', 'WORKSHOP'].includes(curStatus)) {
          fields.status = 'IN_PROGRESS';
        }
      }

      // FAILED auto-flip: every real pair flagged unsuccessful → the job as a
      // whole is FAILED (the board badge says so at a glance and the mobile
      // queue drops it). Unticking the last FAILED flag flips it back to
      // IN_PROGRESS. An explicit status in the same PATCH always wins, and a
      // terminal COMPLETED/CANCELLED is never overridden.
      if (!('status' in fields)) {
        const contentPairs = pairs.filter(
          (p) => (p.workshop ?? '').trim() || (p.scope ?? '').trim(),
        );
        const allFailed =
          contentPairs.length > 0 && contentPairs.every((p) => p.unsuccessful === true);
        const jobStatus = String(gateRow?.status ?? '').toUpperCase();
        if (allFailed && !['COMPLETED', 'CANCELLED', 'FAILED'].includes(jobStatus)) {
          fields.status = 'FAILED';
        } else if (!allFailed && jobStatus === 'FAILED') {
          fields.status = 'IN_PROGRESS';
        }
      }

      fields.workshopScopes = pairs.length ? JSON.stringify(pairs) : '';
      if (!('sendToWorkshop' in fields)) {
        fields.sendToWorkshop = pairs.flatMap((p) => (p.workshop ? [p.workshop] : [])).join(' · ');
      }
      if (!('jobScope' in fields)) {
        fields.jobScope = pairs.flatMap((p) => (p.scope ? [p.scope] : [])).join(' · ');
      }
    }

    const req = pool.request();
    req.input('id', sql.VarChar(100), id);

    const agreement = checkAgreement ? await prepareAgreementPatch(req, id, fields) : null;
    if (checkAgreement && !agreement && ('agreementNo' in fields || 'vehicleNumber' in fields)) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }
    const setClauses: string[] = [...(agreement?.clauses ?? [])];
    const paramOf: Record<string, string> = {};
    let pi = 0;
    for (const [key, value] of Object.entries(fields)) {
      if (key === 'agreementNo') continue;
      const col = EDITABLE_FIELDS[key];
      if (!col) continue;
      const p = `p${pi++}`;
      paramOf[key] = p;
      setClauses.push(`${col} = @${p}`);
      req.input(p, sql.NVarChar, value == null ? null : String(value));
    }
    // A job moved to another date/slot lands at the END of its new slot's run
    // order instead of colliding with whoever already holds its old number.
    if (paramOf.jobDate || paramOf.timeSlot) {
      setClauses.push(slotOrderOnMoveClause(paramOf.jobDate, paramOf.timeSlot));
    }
    // A job entering or leaving a section (Wait List, a rental lane, Ready to
    // return, …) drops its section run order — it lands at the bottom of the
    // new section's unranked block. Skipped while the column can't exist.
    if ((paramOf.timeSlot || paramOf.status) && (await ensureLaneRankColumn())) {
      setClauses.push(laneRankOnMoveClause(paramOf.timeSlot, paramOf.status));
    }

    // Replacement decision: 'NONE' = no replacement needed; 'NEEDED' = replacement
    // needed, awaiting assign; '' / null = clear (back to pending/undecided).
    if (hasReplacementDecision && decisionAllowed) {
      const p = `p${pi++}`;
      setClauses.push(`replacement_decision = @${p}`);
      const v = replacementDecisionVal;
      req.input(p, sql.NVarChar, v == null || v === '' ? null : String(v));
    }

    if (!setClauses.length && agreement) return NextResponse.json({ success: true });
    if (setClauses.length === 0) return NextResponse.json({ success: false, error: 'No valid fields' }, { status: 400 });
    setClauses.push('updated_at = GETDATE()');

    // Entering Ready To Return: stamp the RTR clock — drives the "Day N"
    // badge and the 60-day retention window of the Ready To Return section.
    // Only on a real transition (current status differs) so unrelated edits
    // while already in RTR never reset the clock.
    if (String(fields.status ?? '').toUpperCase() === 'READY_RETURN') {
      const cur = await pool.request()
        .input('sid', sql.VarChar(100), id)
        .query('SELECT status FROM fc_detailing_jobs WHERE id = @sid');
      if ((cur.recordset[0]?.status ?? '') !== 'READY_RETURN') {
        setClauses.push('ready_return_at = GETDATE()');
      }
    }

    // Completing from the web: stamp the actual completer — otherwise the
    // completed-job view falls back to the dispatched runner's name.
    const completing =
      String(fields.status ?? '').toUpperCase() === 'COMPLETED' ||
      String(fields.taskStatus ?? '').toUpperCase() === 'COMPLETED';
    if (completing) {
      const me = await pool.request()
        .input('uid', sql.Int, user.userId)
        .query('SELECT full_name FROM users WHERE id = @uid');
      const completedBy = me.recordset[0]?.full_name || user.email;
      req.input('completed_by', sql.NVarChar(255), completedBy);
      setClauses.push('completed_by = @completed_by');
    }

    // Move trail: capture the pre-update schedule when a human changes the
    // date or slot, so the Job Journey and past-day ghosts stay complete.
    let preMove: { date: string; slot: string | null } | null = null;
    if ('jobDate' in fields || 'timeSlot' in fields) {
      const cur = await pool.request()
        .input('mid', sql.VarChar(100), id)
        .query('SELECT CONVERT(varchar(10), job_date, 23) AS d, time_slot FROM fc_detailing_jobs WHERE id = @mid');
      const row = cur.recordset[0];
      if (row) preMove = { date: row.d, slot: row.time_slot ?? null };
    }

    const overrideAuditFailed = await recordBookingOverride(holdGuard, user, { where: 'Command Center job (replacement plate)', ref: id });
    if (overrideAuditFailed) return overrideAuditFailed;
    const updated = await req.query(`UPDATE fc_detailing_jobs SET ${setClauses.join(', ')} WHERE id = @id${agreement?.guard ?? ''}`);
    if (agreement && updated.rowsAffected[0] === 0) {
      return NextResponse.json({ success: false, error: 'Vehicle or agreement changed. Reload and try again.' }, { status: 409 });
    }
    if (agreement && agreement.oldNo !== agreement.newNo) {
      await onJobAgreementChanged(id, agreement.oldNo, agreement.newNo);
    }

    // Completing from the web closes the replicated breakdown case too —
    // breakdown_cases is what the mobile Recoveries pool reads, so without
    // this the job stays "Active" on mobile forever (the mirror of the
    // auto-flow block in /api/mobile/breakdown-reports). Best-effort: the
    // planner job is already completed either way.
    if (String(fields.status ?? '').toUpperCase() === 'COMPLETED') {
      try {
        await pool.request()
          .input('jid', sql.VarChar(100), id)
          .query(`
            UPDATE breakdown_cases
            SET status = 'RESOLVED', resolved_at = GETDATE()
            WHERE source_detailing_job_id = @jid
              AND status NOT IN ('RESOLVED', 'CANCELLED');

            UPDATE md
            SET md.status = 'COMPLETED', md.completed_at = GETDATE(), md.updated_at = GETDATE()
            FROM fc_mobile_dispatches md
            JOIN breakdown_cases bc ON bc.id = md.case_id
            WHERE md.case_type = 'BREAKDOWN'
              AND bc.source_detailing_job_id = @jid
              AND md.status IN ('DISPATCHED', 'ACK');
          `);
      } catch (caseErr) {
        console.error('[detailing PATCH] breakdown-case completion cascade failed:', caseErr);
      }
    }

    // Cancelling the planner job never touches the breakdown case or its
    // dispatches (business rule 2026-10-12): the CCR may still be driving the
    // car to the location. The case closes on its own (field recovery report,
    // or "Resolve case" on the Recoveries page).

    // Reassignment reconciliation: CCRs whose pairs left this job lose their
    // open dispatch, unless pick-up-by / attended-by still names them (they
    // remain involved). Best-effort — a failure here must not fail the PATCH.
    if (removedCcrEmails.length > 0) {
      try {
        const cancelReq = pool.request();
        cancelReq.input('cid', sql.VarChar(100), id);
        const emailParams = removedCcrEmails.map((e, i) => {
          cancelReq.input(`ce${i}`, sql.VarChar(255), e);
          return `@ce${i}`;
        });
        await cancelReq.query(`
          UPDATE d
          SET d.status = 'CANCELLED', d.cancelled_at = GETDATE(), d.updated_at = GETDATE()
          FROM fc_mobile_dispatches d
          JOIN mobile_users u ON u.id = d.mobile_user_id
          JOIN fc_detailing_jobs j ON j.id = d.case_id
          WHERE d.case_type = 'DETAILING'
            AND d.case_id = @cid
            AND d.status IN ('DISPATCHED', 'ACK')
            AND LOWER(u.email) IN (${emailParams.join(', ')})
            AND NOT (
              LOWER(ISNULL(u.full_name, '')) <> ''
              AND LOWER(ISNULL(u.full_name, '')) IN (LOWER(ISNULL(j.pick_up_by, '')), LOWER(ISNULL(j.attended_by, '')))
            )
        `);
      } catch (cancelErr) {
        console.error('[detailing PATCH] stale-dispatch reconciliation failed:', cancelErr);
      }
    }

    // Planner FAILED tick → failed-visit pay for the CCR on it ($2, plus $12
    // when eligible). An unassigned visit has nobody to pay. Best-effort.
    const payable = addedFailures.filter(({ failure }) => failure.ccr || failure.ccrEmail);
    const failedByCce = payable.length > 0
      ? `${await resolveActorName(user.userId, user.email).catch(() => user.email)} (CCE)`
      : '';
    await Promise.all(payable.map(({ seq, pair, failure }) =>
      recordFailedVisit({
        jobId: id,
        seq,
        ccrEmail: failure.ccrEmail ?? null,
        ccrName: failure.ccr ?? null,
        startedAt: failure.startedAt ?? pair.startedAt ?? null,
        failedAt: failure.at,
        failedBy: failedByCce,
        reason: failure.reason ?? null,
      }).catch((payErr) => console.error('[detailing PATCH] failed-visit pay failed:', payErr)),
    ));

    if (preMove) {
      const toDate = 'jobDate' in fields ? String(fields.jobDate) : preMove.date;
      const toSlot = 'timeSlot' in fields ? String(fields.timeSlot) : preMove.slot;
      if (toDate !== preMove.date || toSlot !== preMove.slot) {
        await recordJobMove(pool, {
          jobId: id,
          fromDate: preMove.date,
          fromSlot: preMove.slot,
          toDate,
          toSlot,
          reason: 'MANUAL',
          movedBy: user.email,
        });
      }
    }

    // Moved into the Breakdown lane: replicate into an OPEN breakdown case so
    // the red panel + Recoveries pick it up (same bridge as POST). Idempotent
    // on the case side; best-effort here.
    if (String(fields.timeSlot ?? '') === 'BREAKDOWN') {
      // Same CRSR identity a job created in the lane gets. Read AFTER the
      // update above so a detail_id set in this same PATCH counts as taken —
      // an existing ref is never overwritten. Best-effort, like the
      // replication below.
      try {
        const refRow = await pool.request()
          .input('rid', sql.VarChar(100), id)
          .query<{ detail_id: string | null }>('SELECT detail_id FROM fc_detailing_jobs WHERE id = @rid');
        if (refRow.recordset.length > 0 && !String(refRow.recordset[0].detail_id ?? '').trim()) {
          await pool.request()
            .input('rid', sql.VarChar(100), id)
            .input('ref', sql.NVarChar(100), await nextJobRef('CRSR'))
            .query(`
              UPDATE fc_detailing_jobs
              SET detail_id = @ref
              WHERE id = @rid
                AND (detail_id IS NULL OR LTRIM(RTRIM(detail_id)) = '')
            `);
        }
      } catch (refErr) {
        console.error('[detailing PATCH] CRSR job-ref minting failed:', refErr);
      }

      try {
        await replicateBreakdownLaneJob(id);
      } catch (replErr) {
        console.error('[detailing PATCH] breakdown-case replication failed:', replErr);
      }
    }

    // Auto-geocode keyed-in address into fc_location_pings (fire-and-forget, never blocks the response).
    if (fields.address) void recordGeocodedPing({ text: String(fields.address), vehicle: fields.vehicleNumber ? String(fields.vehicleNumber) : null, jobId: id }).catch(() => {});

    // Audit log — best-effort, non-blocking.
    logPatchAudit(
      user,
      'detailing',
      'fc_detailing_jobs',
      id,
      agreement?.auditFields ?? fields,
      EDITABLE_FIELDS,
    ).catch((e) => console.error('[detailing PATCH] audit failed:', e));
    if (cutoffOverride) {
      logActionAudit(user, {
        action: 'UPDATE',
        module: 'detailing',
        recordTable: 'fc_detailing_jobs',
        recordId: id,
        fieldName: 'timeSlot',
        newValue: cutoffOverride.slot,
        summary: `Promoted past cutoff to ${SLOT_LABELS[cutoffOverride.slot]} on ${cutoffOverride.jobDate} — reason: ${overrideReason}`,
      }).catch((e) => console.error('[detailing PATCH] cutoff-override audit failed:', e));
    }

    // Sync to Workshop if sendToWorkshop or vehicleNumber was touched
    if ('sendToWorkshop' in fields || 'vehicleNumber' in fields) {
      try {
        await syncDetailingToWorkshop(id);
      } catch (syncErr) {
        // Non-critical — don't fail the PATCH if workshop sync fails
        console.error('[detailing PATCH] workshop sync failed:', syncErr);
      }
    }

    // Vendor portal (Task 2.8): a job moved to WORKSHOP is released to its
    // workshop vendor. Fire-and-forget — never fails the save.
    if (String(fields.status ?? '').toUpperCase() === 'WORKSHOP') {
      releaseToVendor({
        detailingJobId: id,
        workshopName: typeof fields.sendToWorkshop === 'string' && fields.sendToWorkshop.trim() ? fields.sendToWorkshop : null,
        releasedBy: user.userId,
      }).catch((err) => console.error('[vendor-portal] release failed:', err));
    }

    if (EARLY_JOB_FIELDS.some((k) => k in fields)) {
      await autoTagAfterSave(id, { userId: user.userId, email: user.email });
    }

    return NextResponse.json({ success: true, ...holdResponseExtra(holdGuard) });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

// DELETE — cancel a detailing job (soft-cancel). Used by the Wait List
// "Cancel" action to remove a parked job from the backlog. Keeps the row for
// audit but flags it CANCELLED so it drops out of the Wait List and boards.
export async function DELETE(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json().catch(() => null);
    const id = body?.id as string | undefined;
    if (!id) return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });

    const pool = await getPool();
    const result = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query(`
        UPDATE fc_detailing_jobs
        SET status = 'CANCELLED', updated_at = GETDATE()
        WHERE id = @id AND (status IS NULL OR status <> 'CANCELLED');
        SELECT @@ROWCOUNT AS rows;
      `);

    if ((result.recordset[0]?.rows ?? 0) === 0) {
      return NextResponse.json({ success: false, error: 'Job not found or already cancelled' }, { status: 404 });
    }

    // Only the planner job is cancelled — a linked breakdown case and its
    // open recovery dispatches stay as they are (independent, see PATCH).

    logPatchAudit(
      user,
      'detailing',
      'fc_detailing_jobs',
      id,
      { status: 'CANCELLED' },
      EDITABLE_FIELDS,
    ).catch((e) => console.error('[detailing DELETE] audit failed:', e));

    // A cancelled job earns no $25 (R6) — drop the tag.
    await autoTagAfterSave(id, { userId: user.userId, email: user.email });

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const SLOT_LABELS: Record<string, string> = { '0930': '0930 - 1000', '1130': '1130 - 1200', '1330': '1330 - 1400' };
const OVERRIDE_REASON_MAX = 500;
// POST — create new detailing job
export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canCreateInModule(rolesOf(user), 'detailing'))) {
      return NextResponse.json({ success: false, error: 'No permission to create Command Center jobs' }, { status: 403 });
    }

    const body = await request.json();
    const { date: bodyDate, timeSlot, duplicateOf: duplicateOfRaw, accidentHoldOverride, preOpenOverride, ...fields } = body;
    const withAgreement = await agreementColumnsReady();
    const agreement = agreementBody.safeParse(withAgreement ? fields : {});
    if (!agreement.success) return NextResponse.json({ success: false, error: 'Invalid agreement' }, { status: 400 });
    const textError = jobTextError(fields);
    if (textError) return NextResponse.json({ success: false, error: textError }, { status: 400 });
    let date = bodyDate;
    if (!date || !timeSlot) return NextResponse.json({ success: false, error: 'date and timeSlot required' }, { status: 400 });
    const duplicateOf = typeof duplicateOfRaw === 'string' ? duplicateOfRaw.trim().slice(0, 100) : '';

    // Replacement Yes/No decision from the create form — same contract as
    // PATCH: 'NEEDED' (replacement needed, awaiting assign), 'NONE' (no
    // replacement), '' / null / absent (undecided). Not an EDITABLE_FIELDS
    // column, so pull it out before the generic field loop.
    const replacementDecision = fields.replacementDecision;
    delete fields.replacementDecision;
    if (!(replacementDecision == null || replacementDecision === '' || replacementDecision === 'NONE' || replacementDecision === 'NEEDED')) {
      return NextResponse.json({ success: false, error: 'Invalid replacement decision' }, { status: 400 });
    }

    const vehReplErr = checkVehReplRemarks(fields);
    if (vehReplErr) return NextResponse.json({ success: false, error: vehReplErr }, { status: 400 });

    // Workshop + Job Scope pairs: validate JSON and mirror into the legacy
    // single-value columns — same contract as PATCH.
    if ('workshopScopes' in fields) {
      const parsedPairs = parseWorkshopScopes(fields.workshopScopes);
      if (parsedPairs === null) {
        return NextResponse.json({ success: false, error: 'Invalid workshop/job-scope entries' }, { status: 400 });
      }
      // A new job has no Depart yet — only the Depart endpoint writes the stamp.
      const pairs = keepServerDepartStamps(parsedPairs, []);
      fields.workshopScopes = pairs.length ? JSON.stringify(pairs) : '';
      if (!('sendToWorkshop' in fields) || !fields.sendToWorkshop) {
        fields.sendToWorkshop = pairs.flatMap((p) => (p.workshop ? [p.workshop] : [])).join(' · ');
      }
      if (!('jobScope' in fields) || !fields.jobScope) {
        fields.jobScope = pairs.flatMap((p) => (p.scope ? [p.scope] : [])).join(' · ');
      }
    }

    const pool = await getPool();

    // Duplicate button on a rental-section job: copy the customer / vehicle
    // facts from the source row into another rental lane (never from the
    // client body). See src/server/detailing/duplicateJob.ts.
    let duplicateNote: string | null = null;
    if (duplicateOf) {
      const source = await loadDuplicateSource(pool, duplicateOf, withAgreement);
      if (!source) return NextResponse.json({ success: false, error: 'Job to duplicate not found' }, { status: 404 });
      if (!isDuplicateTarget(timeSlot, source.lane)) {
        return NextResponse.json(
          { success: false, error: 'Duplicate into Open Rental, Close Rental or Safekeeping — a different lane from the original' },
          { status: 400 },
        );
      }
      for (const key of Object.keys(DUPLICATE_COPY_COLUMNS)) delete fields[key];
      Object.assign(fields, source.fields);
      date = duplicateDate(source.jobDate, todaySg());
      duplicateNote = `Duplicated from ${source.ref ?? source.fields.vehicleNumber ?? 'job'}`;
    }

    // Duplicate-vehicle guard — one open detailing job per vehicle per day.
    // WAITLIST entries ignore date uniqueness since the list is intentionally cross-day.
    // A Duplicate is only blocked by an open job for the vehicle in its TARGET
    // lane — the sibling rental lanes are the point of duplicating.
    const vehicleNumber = fields.vehicleNumber ? String(fields.vehicleNumber).trim().toUpperCase() : null;
    if (vehicleNumber && timeSlot !== 'WAITLIST') {
      const dup = await pool.request()
        .input('veh', sql.VarChar(50), vehicleNumber)
        .input('d', sql.VarChar(10), date)
        .input('lane', sql.VarChar(30), timeSlot)
        .query(`
          SELECT TOP 1 id, time_slot, status
          FROM fc_detailing_jobs
          WHERE UPPER(LTRIM(RTRIM(vehicle_number))) = @veh
            AND job_date = @d
            AND time_slot <> 'WAITLIST'
            ${duplicateNote ? 'AND time_slot = @lane' : ''}
            AND (status IS NULL OR status NOT IN ('COMPLETED', 'CANCELLED'))
        `);
      if (dup.recordset[0]) {
        const existing = dup.recordset[0];
        return NextResponse.json(
          {
            success: false,
            error: `${vehicleNumber} already has a detailing job on ${date} (slot ${existing.time_slot}). Duplicate jobs are not allowed.`,
            code: 'DUPLICATE_JOB',
            existingId: existing.id,
          },
          { status: 409 },
        );
      }
    }

    // Accident booking guard (flag-gated): only plates this job hands to a
    // customer — see dispatchedJobPlates for the rule.
    const holdGuard = await guardBooking(user, dispatchedJobPlates(timeSlot, fields), accidentHoldOverride);
    if (!holdGuard.ok) return holdGuard.response;

    // Pre-open guard (flag-gated): the own vehicle an Open Rental job hands
    // out must be QC-signed. Guard only — creating a job is not a handover, so
    // nothing is consumed here (E1); replacement assigns are not guarded (E6).
    const preOpenGuard = await guardPreOpen(user, openRentalDeliveryPlate(timeSlot, fields), preOpenOverride);
    if (!preOpenGuard.ok) return preOpenGuard.response;

    // Enforce slot limits — auto-redirect to WAITLIST if full OR past cutoff
    let effectiveSlot = timeSlot;
    if (isPastCutoff(timeSlot, date)) {
      effectiveSlot = 'WAITLIST';
    }
    const limit = (await getEffectiveSlotLimits())[effectiveSlot];
    if (limit) {
      const countResult = await pool.request()
        .input('d', sql.VarChar(10), date)
        .input('s', sql.VarChar(30), timeSlot)
        .query("SELECT COUNT(*) AS cnt FROM fc_detailing_jobs WHERE job_date = @d AND time_slot = @s AND (status IS NULL OR status <> 'CANCELLED')");
      const count = countResult.recordset[0]?.cnt || 0;
      if (count >= limit) {
        effectiveSlot = 'WAITLIST';
      }
    }

    // Get next slot_order
    const orderResult = await pool.request()
      .input('date', sql.VarChar(10), date)
      .input('slot', sql.VarChar(30), effectiveSlot)
      .query('SELECT ISNULL(MAX(slot_order), 0) + 1 AS next_order FROM fc_detailing_jobs WHERE job_date = @date AND time_slot = @slot');
    const nextOrder = orderResult.recordset[0]?.next_order || 1;

    const id = newDetailingJobId();

    // Job PIC = whoever created the job. The web forms send their own value
    // (the vehicle's Fleet CCE, else the logged-in user), but every other
    // caller used to leave job_pic NULL — resolve the creator here so the
    // column is never blank on a job this system created.
    const actorName = await resolveActorName(user.userId, user.email);

    const columns = ['id', 'job_date', 'time_slot', 'slot_order'];
    const values = [`@id`, `@date`, `@slot`, String(nextOrder)];
    const req = pool.request();
    req.input('id', sql.VarChar(100), id);
    req.input('date', sql.VarChar(10), date);
    req.input('slot', sql.VarChar(30), effectiveSlot);

    let pi = 0;
    for (const [key, value] of Object.entries(fields)) {
      if (key === 'agreementNo') continue;
      const col = EDITABLE_FIELDS[key];
      if (!col || !value) continue;
      const p = `p${pi++}`;
      columns.push(col);
      values.push(`@${p}`);
      req.input(p, sql.NVarChar, String(value));
    }

    if (withAgreement) {
      const decision = duplicateOf ? {
        no: fields.agreementNo ?? null, status: fields.agreementStatus ?? null,
        source: fields.agreementSource ?? null, checked: false,
      } : await decideAgreement(vehicleNumber ?? '', agreement.data.agreementNo);
      const bound = bindAgreement(req, decision, duplicateOf ? fields.agreementCheckedAt : undefined);
      columns.push(...Object.keys(bound));
      values.push(...Object.values(bound));
    }

    if (!columns.includes('job_pic') && actorName) {
      columns.push('job_pic');
      values.push('@jobPicDefault');
      req.input('jobPicDefault', sql.NVarChar, actorName.slice(0, 100));
    }

    // Recovery/Breakdown jobs carry a CRSR identity from the moment they are
    // created, rather than waiting for the first CCR/SRT link to mint one.
    // Best-effort: a sequence failure must never fail the create — the job ref
    // is still back-filled when the link is minted.
    if (effectiveSlot === 'BREAKDOWN' && !columns.includes('detail_id')) {
      try {
        req.input('crsrRef', sql.NVarChar, await nextJobRef('CRSR'));
        columns.push('detail_id');
        values.push('@crsrRef');
      } catch (refErr) {
        console.error('[detailing POST] CRSR job-ref minting failed:', refErr);
      }
    }

    if (replacementDecision === 'NONE' || replacementDecision === 'NEEDED') {
      columns.push('replacement_decision');
      values.push('@rdec');
      req.input('rdec', sql.NVarChar, replacementDecision);
    }

    const auditCtx = { where: 'Command Center job', ref: id };
    const overrideAuditFailed = await recordBookingOverride(holdGuard, user, auditCtx);
    if (overrideAuditFailed) return overrideAuditFailed;
    const preOpenAuditFailed = await recordPreOpenOverride(preOpenGuard, user, auditCtx);
    if (preOpenAuditFailed) return preOpenAuditFailed;
    await req.query(`INSERT INTO fc_detailing_jobs (${columns.join(', ')}) VALUES (${values.join(', ')})`);
    // Warn mode: the job went ahead without a valid QC sign-off (best-effort, never throws).
    await recordPreOpenWarning(preOpenGuard, { userId: user.userId }, auditCtx);

    // First History entry — who created the job, from the system login.
    // Best-effort: a missing history row must never fail the create.
    try {
      await recordJobAction({
        jobId: id,
        action: 'JOB_CREATED',
        reason: duplicateNote ?? 'Job created',
        detail: `${effectiveSlot} · ${date}`,
        actorEmail: user.email,
        actorName,
      });
    } catch (histErr) {
      console.error('[detailing POST] job-created history row failed:', histErr);
    }

    // Early Job $25: Job Time up to 09:15 tags the job (best-effort).
    await autoTagAfterSave(id, { userId: user.userId, email: user.email });

    // Breakdown lane: the board renders breakdowns from breakdown_cases (the
    // red panel + Recoveries page), not from the detailing lane — replicate
    // the job into an OPEN case so it actually shows up there. Best-effort:
    // a replication failure (e.g. plate missing from the vehicle master)
    // must never fail the create.
    if (effectiveSlot === 'BREAKDOWN') {
      try {
        await replicateBreakdownLaneJob(id);
      } catch (replErr) {
        console.error('[detailing POST] breakdown-case replication failed:', replErr);
      }
    }

    // Sync to Workshop if sendToWorkshop was provided
    if (fields.sendToWorkshop) {
      try {
        await syncDetailingToWorkshop(id);
      } catch (syncErr) {
        console.error('[detailing POST] workshop sync failed:', syncErr);
      }
    }

    // Open Rental bridge: a Command Center "Open Rental" dispatch (OPEN_RENTAL slot,
    // jobScope='Rental') also surfaces on the Open Rentals page as an unassigned
    // OPEN_RENTAL_HANDOFF job. Best-effort + de-duped per vehicle (one open
    // handoff at a time). Never fails the detailing create.
    if (
      (effectiveSlot === OPEN_RENTAL_SLOT || effectiveSlot === LEGACY_RENTAL_SLOT) &&
      String(fields.jobScope ?? '').toLowerCase() === 'rental' &&
      vehicleNumber
    ) {
      try {
        const vres = await pool
          .request()
          .input('vn', sql.NVarChar(50), vehicleNumber)
          .query('SELECT TOP 1 id FROM vehicles WHERE UPPER(LTRIM(RTRIM(vehicle_number))) = @vn');
        const vehicleId: string | undefined = vres.recordset[0]?.id;
        if (vehicleId) {
          const dup = await pool
            .request()
            .input('vid', sql.NVarChar(100), vehicleId)
            .query(
              `SELECT TOP 1 id FROM jobs WHERE job_type = 'OPEN_RENTAL_HANDOFF' AND source_vehicle_id = @vid AND status IN ('PENDING','IN_PROGRESS')`,
            );
          if (dup.recordset.length === 0) {
            const company = fields.company ? String(fields.company) : null;
            const ojId = `j${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
            await pool
              .request()
              .input('id', sql.NVarChar(100), ojId)
              .input('title', sql.NVarChar(255), `Open Rental: ${company || 'Unknown customer'}`.slice(0, 255))
              .input('vid', sql.NVarChar(100), vehicleId)
              .input('createdBy', sql.Int, user.userId)
              .query(`
                INSERT INTO jobs (
                  id, job_type, status, priority, title, source_vehicle_id,
                  created_by_user_id, created_at, updated_at
                ) VALUES (
                  @id, 'OPEN_RENTAL_HANDOFF', 'PENDING', 'NORMAL', @title, @vid,
                  @createdBy, GETDATE(), GETDATE()
                )
              `);
          }
        }
      } catch (bridgeErr) {
        console.error('[detailing POST] open-rental bridge failed:', bridgeErr);
      }
    }

    const movedToWaitlist = effectiveSlot !== timeSlot;

    // Broadcast to all connected clients for top-right toast
    try {
      pushDetailingAdded({
        id,
        vehicleNumber: (fields as { vehicleNumber?: string }).vehicleNumber ?? null,
        timeSlot,
        effectiveSlot,
        movedToWaitlist,
        addedBy: user.email,
        addedById: user.userId,
        date,
      });
    } catch (emitErr) {
      console.error('[detailing POST] event emit failed:', emitErr);
    }

    return NextResponse.json(
      { success: true, data: { id, movedToWaitlist, effectiveSlot }, ...holdResponseExtra(holdGuard), ...preOpenResponseExtra(preOpenGuard) },
      { status: 201 },
    );
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
