import { plainText } from '@/lib/plainText';
import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { z } from 'zod';
import { getReadPool, getPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { db } from '@/server/db';
import { todaySg } from '@/lib/sgTime';
import { normalizeWorkshopScopes, withPairSeqs } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { nextJobRef } from '@/server/detailing/jobRef';
import { replicateBreakdownLaneJob } from '@/server/detailing/breakdownReplication';
import { findOrCreateListedVehicleId } from '@/server/vehicles/vehicleMaster';
import { reportedAtIso } from '@/server/sla/recoveryIdle';
import { ensureHoldColumns } from '@/server/recoveries/breakdownHold';
import { recordJobAction } from '@/server/detailing/jobActions';
import {
  canViewMobileRecoveryPool,
  resolveMobileCallerWebUser,
} from '@/server/mobile/resolveCallerWebUser';

/**
 * GET /api/mobile/recoveries
 *
 * Returns the caller's open recoveries. A breakdown is "assigned" to the
 * caller if either:
 *   - breakdown_cases.assigned_to maps (via web user matching this mobile
 *     user's email) to the caller, OR
 *   - an fc_mobile_dispatches row exists for (caseType=BREAKDOWN, caseId=bc.id,
 *     mobileUserId=caller) that is not CANCELLED.
 *
 * Resolved cases are excluded.
 */

interface RecoveryDto {
  id: string;
  /** Job reference of the detailing job this case was replicated from
   *  (fc_detailing_jobs.detail_id, e.g. CRSR00042) — null for cases raised
   *  outside the Command Center lane, or before a ref was minted. */
  detailId: string | null;
  /** fc_detailing_jobs.id of the source job — tapping the row opens the
   *  Recoveries Form on this job; null falls back to the case detail page. */
  sourceJobId: string | null;
  vehicleNumber: string;
  vehicleModel: string;
  customerName: string | null;
  customerPhone: string | null;
  summary: string;
  location: string | null;
  incidentType: string | null;
  urgency: string | null;
  severity: string;
  status: string;
  towRequired: boolean;
  reportedAt: string;
  /** DISPATCHED | ONSITE | RECOVERED | CANCELLED | null — field lifecycle. */
  recoveryStatus: string | null;
  /** Who holds the case (latest active dispatch, else assigned_to) — null =
   *  unclaimed pool job anyone can Accept. */
  assigneeName: string | null;
  /** The caller holds this case. */
  mine: boolean;
  /** PENDED | PEND_REPLACEMENT | null — week-lead hold placed on the job. */
  holdStatus: string | null;
  /** Reason keyed in when the hold was placed. */
  holdReason: string | null;
  /** CCE flagged the job as needing a replacement vehicle and none is
   *  assigned yet — the SRT-facing "replacement required" indicator. */
  replacementNeeded: boolean;
  /** Replacement plate once the CCE assigns one — flips the pend-replacement
   *  banner to "Replacement issued". */
  replacementVehicle: string | null;
  /** SRT part is done but the case is not resolved yet — the vehicle sits at
   *  the workshop (source job COMPLETED / WORKSHOP / READY_RETURN). The card
   *  lists under Completed with a "Workshop" chip instead of "Resolved". */
  atWorkshop: boolean;
}

/**
 * The SRT part of a recovery is its ORIGINAL workshop pair (lowest visit
 * seq). Once that visit completes, the case is done for the Recovery flow
 * even when a later-added detailing scope keeps the source job open.
 */
function originalScopeDone(raw: unknown): boolean {
  const pairs = withPairSeqs(
    normalizeWorkshopScopes(typeof raw === 'string' ? raw : null),
  ).filter((p) => (p.workshop ?? '').trim() || (p.scope ?? '').trim());
  if (pairs.length === 0) return false;
  const originalSeq = Math.min(...pairs.map((p) => p.seq ?? Infinity));
  return pairs.some((p) => (p.seq ?? Infinity) === originalSeq && p.completed === true);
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
    const pool = await getReadPool();
    const callerWebUser = await resolveMobileCallerWebUser(pool, mobileUser.email);
    if (!callerWebUser || !canViewMobileRecoveryPool(callerWebUser)) {
      return NextResponse.json(
        { success: false, error: 'Not authorized to view the recovery pool' },
        { status: 403 },
      );
    }

    // Shared pool — every CCR/SRT sees every open breakdown/accident case.
    // Ownership rides along: the latest active dispatch names the holder
    // (falling back to assigned_to), and `mine` marks the caller's own cases.
    // ?completed=1 flips to the archive (last 60 days): RESOLVED cases plus
    // open cases whose SRT part is done — the source job reached COMPLETED /
    // WORKSHOP / READY_RETURN, so the vehicle waits at the workshop and the
    // Active list must not keep showing the job as the SRT's work.
    const completedOnly = new URL(request.url).searchParams.get('completed') === '1';
    const srtDone = `dj.status IN ('COMPLETED', 'WORKSHOP', 'READY_RETURN')`;
    // The completed branch over-selects (any case with source-job pairs) so
    // the JS filter below can also archive cases whose ORIGINAL recovery
    // scope is done while a later-added detailing scope keeps the job
    // IN_PROGRESS — those must not resurface on Active.
    const statusWhere = completedOnly
      ? `bc.reported_at >= DATEADD(day, -60, GETDATE())
         AND (bc.status = 'RESOLVED' OR (bc.status NOT IN ('RESOLVED', 'CANCELLED') AND (${srtDone} OR dj.workshop_scopes IS NOT NULL)))`
      : `bc.status NOT IN ('RESOLVED', 'CANCELLED') AND (dj.status IS NULL OR NOT ${srtDone})`;
    await ensureHoldColumns();
    const result = await pool
      .request()
      .input('me', sql.NVarChar(100), mobileUser.id)
      .query(`
      SELECT
        bc.id, bc.status, bc.severity, bc.summary, bc.location,
        bc.incident_type, bc.urgency, bc.tow_required, bc.reported_at,
        bc.customer_name, bc.customer_phone, bc.recovery_status,
        bc.hold_status, bc.hold_reason,
        v.vehicle_number, v.model AS vehicle_model,
        dj.detail_id, dj.id AS source_job_id, dj.status AS source_job_status,
        dj.workshop_scopes AS source_workshop_scopes,
        dj.replacement_decision, dj.replacement_vehicle,
        holder.holder_name, holder.holder_mobile_user_id,
        assignedWeb.full_name AS assigned_web_name,
        assignedWeb.email AS assigned_web_email,
        CASE WHEN assignedWeb.id IS NOT NULL AND (
          assignedWeb.role = 'srt' OR ',' + COALESCE(assignedWeb.roles, '') + ',' LIKE '%,srt,%'
        ) THEN 1 ELSE 0 END AS assigned_web_is_srt
      FROM breakdown_cases bc
      LEFT JOIN vehicles v ON v.id = bc.vehicle_id
      LEFT JOIN fc_detailing_jobs dj ON dj.id = bc.source_detailing_job_id
      LEFT JOIN users assignedWeb ON assignedWeb.id = bc.assigned_to
      LEFT JOIN (
        SELECT
          ranked.case_id,
          COALESCE(NULLIF(LTRIM(RTRIM(mu.full_name)), ''), mu.email) AS holder_name,
          mu.id AS holder_mobile_user_id
        FROM (
          SELECT
            case_id,
            mobile_user_id,
            ROW_NUMBER() OVER (PARTITION BY case_id ORDER BY dispatched_at DESC) AS rn
          FROM fc_mobile_dispatches
          WHERE case_type = 'BREAKDOWN'
            AND status NOT IN ('CANCELLED', 'COMPLETED')
        ) ranked
        INNER JOIN mobile_users mu ON mu.id = ranked.mobile_user_id
        WHERE ranked.rn = 1
      ) holder ON holder.case_id = bc.id
      WHERE ${statusWhere}
      ORDER BY bc.reported_at DESC
    `);

    const rows = result.recordset.filter((r) => {
      const scopeDone = originalScopeDone(r.source_workshop_scopes);
      if (completedOnly) {
        return (
          r.status === 'RESOLVED' ||
          ['COMPLETED', 'WORKSHOP', 'READY_RETURN'].includes(String(r.source_job_status ?? '')) ||
          scopeDone
        );
      }
      return !scopeDone;
    });

    const data: RecoveryDto[] = rows.map((r) => ({
      id: String(r.id),
      detailId: r.detail_id ?? null,
      sourceJobId: r.source_job_id ?? null,
      vehicleNumber: r.vehicle_number ?? '—',
      vehicleModel: r.vehicle_model ?? '',
      customerName: r.customer_name ?? null,
      customerPhone: r.customer_phone ?? null,
      summary: r.summary ?? '',
      location: r.location ?? null,
      incidentType: r.incident_type ?? null,
      urgency: r.urgency ?? null,
      severity: r.severity ?? 'NORMAL',
      status: r.status,
      towRequired: r.tow_required === true || r.tow_required === 1,
      reportedAt: reportedAtIso(r.reported_at),
      recoveryStatus: r.recovery_status ?? null,
      holdStatus: r.hold_status ?? null,
      holdReason: r.hold_reason ?? null,
      // NEEDED with no plate on the planner job = the CCE still owes the
      // replacement; an assigned plate (or NONE / undecided) clears the flag.
      replacementNeeded:
        String(r.replacement_decision ?? '').toUpperCase() === 'NEEDED' &&
        String(r.replacement_vehicle ?? '').trim() === '',
      replacementVehicle: String(r.replacement_vehicle ?? '').trim() || null,
      atWorkshop:
        r.status !== 'RESOLVED' &&
        (['COMPLETED', 'WORKSHOP', 'READY_RETURN'].includes(String(r.source_job_status ?? '')) ||
          originalScopeDone(r.source_workshop_scopes)),
      // Holder is an active SRT dispatch, else assigned_to only when that
      // web user is an SRT — a CCE/creator on assigned_to is not a claim.
      assigneeName:
        r.holder_name ?? (r.assigned_web_is_srt ? r.assigned_web_name : null) ?? null,
      // Mine via the dispatch row, or (dispatch-less SRT assignment) via
      // the assigned web user's email matching the caller's.
      mine:
        r.holder_mobile_user_id === mobileUser.id ||
        (r.holder_mobile_user_id == null &&
          Boolean(r.assigned_web_is_srt) &&
          typeof r.assigned_web_email === 'string' &&
          r.assigned_web_email.toLowerCase() === mobileUser.email.toLowerCase()),
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[mobile/recoveries]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load recoveries' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/mobile/recoveries
 *
 * An SRT raises a Recovery/Breakdown job from the field. The job is created in
 * the SAME lane the Command Center writes to — a BREAKDOWN-slot row in
 * fc_detailing_jobs — and then replicated into an OPEN breakdown_case, because
 * the Recoveries page and the planner's red panel both read breakdown_cases and
 * never the detailing lane. Creating only one of the two would leave the job
 * invisible on one side.
 *
 * The plate is resolved against the Prisma vehicle master up front (created
 * from fc_fleet_listing when only the listing has it): the replication step
 * hard-requires it (FK on breakdown_cases.vehicle_id), and failing there
 * would leave a planner row whose case never appears. A plate in neither
 * master is refused with 404 VEHICLE_NOT_FOUND.
 */

/** Flag words the old sheet used in the replacement-vehicle column — never a
 *  plate. Mirrors the guard on PATCH /api/detailing. */
const PLATE_PLACEHOLDERS = new Set([
  'YES', 'NO', 'Y', 'N', 'NA', 'N/A', 'NIL', '-', 'TBC', 'TBA',
]);

const createSchema = z.object({
  vehicleNumber: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, 'Vehicle number is required')
    .max(20, 'Vehicle number too long'),
  vehicleModel: z.string().trim().max(100, 'Vehicle model too long').optional(),
  // A placeholder here ("YES"/"NO"/"TBC") would make the planner treat the job
  // as already assigned a replacement and hide its Assign button, so the plate
  // is held to the same shape the web PATCH enforces.
  replacementVehicle: z
    .string()
    .trim()
    .toUpperCase()
    .max(20, 'Replacement vehicle too long')
    .refine(
      (v) => v === '' || (!PLATE_PLACEHOLDERS.has(v) && /\d/.test(v)),
      'Replacement vehicle must be a real plate number (or leave it empty)',
    )
    .optional(),
  replacementVehicleModel: z
    .string()
    .trim()
    .max(100, 'Replacement vehicle model too long')
    .optional(),
  company: z.string().trim().max(200, 'Company too long').optional(),
  customerName: z.string().trim().max(200, 'Customer name too long').optional(),
  customerPhone: z.string().trim().max(255, 'Customer phone too long').optional(),
  location: plainText(500).trim().optional(),
  workshop: z.string().trim().max(255, 'Workshop too long').optional(),
  scope: z.string().trim().min(2, 'Job scope is required').max(500, 'Job scope too long'),
  jobPic: plainText(100).trim().optional(),
  replacementDecision: z.enum(['NEEDED', 'NONE']),
  remarks: z.string().trim().max(1000, 'Remarks too long').optional(),
  assignToMobileUserId: z.string().trim().max(100, 'Invalid assignee').optional(),
  // Recovery Form parity (2026-08-18): multiple workshop/scope visit pairs,
  // an explicit schedule, and a claim/OT draft that pre-fills the Recovery
  // Form (stored in mobile_draft — the money still flows through the report).
  workshopScopes: z
    .array(
      z.object({
        workshop: z.string().trim().max(255),
        scope: z.string().trim().max(500),
      }),
    )
    .max(10)
    .optional(),
  detailDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
    .refine((d) => {
      const parsed = new Date(`${d}T00:00:00Z`);
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
    }, 'Not a real calendar date')
    .optional(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Expected HH:mm').optional(),
  draft: z
    .record(z.string(), z.union([z.string(), z.boolean(), z.number(), z.array(z.string())]))
    .optional(),
});

/** Statuses that close a detailing job — anything else counts as still open
 *  for the one-job-per-plate-per-day guard. */
const CLOSED_JOB_STATUSES = "'COMPLETED', 'CANCELLED', 'READY_RETURN'";

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }
    const body = parsed.data;

    // The plate must resolve to a Prisma vehicle before we write anything —
    // see the header note on replication. A plate only on fc_fleet_listing
    // (added by the fleet import) gets its vehicles row created here.
    const vehicleId = await findOrCreateListedVehicleId(body.vehicleNumber);
    if (!vehicleId) {
      return NextResponse.json(
        {
          success: false,
          error: 'Vehicle not found in fleet master',
          code: 'VEHICLE_NOT_FOUND',
        },
        { status: 404 },
      );
    }

    const jobDate = body.detailDate ?? todaySg();
    // Write pool for the guard as well as the insert: a read replica's lag
    // would let a double-tapped submit through. fc_detailing_jobs has no
    // client-request id, so this duplicate check IS the idempotency guard.
    const pool = await getPool();

    const dup = await pool
      .request()
      .input('veh', sql.VarChar(50), body.vehicleNumber)
      .input('d', sql.VarChar(10), jobDate)
      .query<{ id: string }>(`
        SELECT TOP 1 id
        FROM fc_detailing_jobs
        WHERE UPPER(LTRIM(RTRIM(vehicle_number))) = @veh
          AND job_date = @d
          AND (status IS NULL OR status NOT IN (${CLOSED_JOB_STATUSES}))
      `);
    if (dup.recordset[0]) {
      return NextResponse.json(
        {
          success: false,
          error: 'This vehicle already has an open job today',
          code: 'DUPLICATE_JOB',
          existingId: dup.recordset[0].id,
        },
        { status: 409 },
      );
    }

    // Assignee: the named SRT when one is given and still resolvable,
    // otherwise the creator takes their own job. The assignee also names the
    // job PIC unless the form supplied one.
    const assignee = body.assignToMobileUserId
      ? await db.mobileUser.findUnique({
          where: { id: body.assignToMobileUserId },
          select: { id: true, email: true, fullName: true },
        })
      : null;
    const target = assignee ?? {
      id: mobileUser.id,
      email: mobileUser.email,
      fullName: mobileUser.fullName,
    };
    const jobPic = (body.jobPic || target.fullName || target.email).slice(0, 100);

    // Job ref (CRSR#####). Best-effort — a mint failure must not cost the SRT
    // their job; the ref can be minted later when the CCE opens the job.
    let detailId: string | null = null;
    try {
      detailId = await nextJobRef('CRSR');
    } catch (refErr) {
      console.error('[mobile/recoveries POST] job ref mint failed:', refErr);
    }

    const orderResult = await pool
      .request()
      .input('date', sql.VarChar(10), jobDate)
      .query<{ next_order: number }>(
        "SELECT ISNULL(MAX(slot_order), 0) + 1 AS next_order FROM fc_detailing_jobs WHERE job_date = @date AND time_slot = 'BREAKDOWN'",
      );
    const nextOrder = orderResult.recordset[0]?.next_order || 1;

    const jobId = `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
    // Visit pairs, seq-numbered the same way the planner writes them so the
    // mobile job number ({detailId}-NN) lines up from the first visit. The
    // multi-pair form array wins; the legacy single workshop/scope pair is the
    // fallback for older clients.
    const rawPairs =
      body.workshopScopes && body.workshopScopes.some((p) => p.workshop || p.scope)
        ? body.workshopScopes.filter((p) => p.workshop || p.scope)
        : [{ workshop: body.workshop ?? '', scope: body.scope }];
    const workshopScopes = JSON.stringify(withPairSeqs(normalizeWorkshopScopes(rawPairs)));
    const joinedScopes = rawPairs.flatMap((p) => (p.scope ? [p.scope] : [])).join(' · ') || body.scope;
    const joinedWorkshops =
      rawPairs.flatMap((p) => (p.workshop ? [p.workshop] : [])).join(' · ') || body.workshop || null;
    const draftJson = body.draft && Object.keys(body.draft).length > 0 ? JSON.stringify(body.draft).slice(0, 100000) : null;

    await pool
      .request()
      .input('id', sql.VarChar(100), jobId)
      .input('date', sql.VarChar(10), jobDate)
      .input('order', sql.Int, nextOrder)
      .input('veh', sql.NVarChar(50), body.vehicleNumber)
      .input('model', sql.NVarChar(100), body.vehicleModel || null)
      .input('replVeh', sql.NVarChar(50), body.replacementVehicle || null)
      .input('replModel', sql.NVarChar(255), body.replacementVehicleModel || null)
      .input('company', sql.NVarChar(200), body.company || null)
      .input('username', sql.NVarChar(200), body.customerName || null)
      .input('contact', sql.NVarChar(255), body.customerPhone || null)
      .input('address', sql.NVarChar(500), body.location || null)
      .input('pic', sql.NVarChar(100), jobPic)
      .input('remarks', sql.NVarChar(1000), body.remarks || null)
      .input('rdec', sql.NVarChar(20), body.replacementDecision)
      .input('detailId', sql.VarChar(100), detailId)
      .input('scopes', sql.NVarChar(sql.MAX), workshopScopes)
      .input('jobScope', sql.NVarChar(500), joinedScopes.slice(0, 500))
      .input('workshop', sql.NVarChar(255), joinedWorkshops ? joinedWorkshops.slice(0, 255) : null)
      .input('jobTime', sql.NVarChar(20), body.startTime ?? null)
      .input('draft', sql.NVarChar(sql.MAX), draftJson)
      .query(`
        INSERT INTO fc_detailing_jobs (
          id, job_date, time_slot, slot_order, status,
          vehicle_number, vehicle_model, replacement_vehicle,
          replacement_vehicle_model, company, username, contact_number,
          address, job_pic, remarks, replacement_decision, detail_id,
          workshop_scopes, job_scope, send_to_workshop, job_time, mobile_draft
        ) VALUES (
          @id, @date, 'BREAKDOWN', @order, 'PENDING',
          @veh, @model, @replVeh,
          @replModel, @company, @username, @contact,
          @address, @pic, @remarks, @rdec, @detailId,
          @scopes, @jobScope, @workshop, @jobTime, @draft
        )
      `);

    // Replication is NOT best-effort here the way it is on the web create: on
    // mobile this IS the recovery case, so a failure is reported rather than
    // swallowed — the planner row exists either way.
    let caseId: string | null = null;
    let replicated = false;
    try {
      const result = await replicateBreakdownLaneJob(jobId);
      caseId = result.id;
      replicated = true;
    } catch (replErr) {
      console.error('[mobile/recoveries POST] breakdown-case replication failed:', replErr);
    }

    if (caseId) {
      // Web-user mirror of the assignee, for breakdown_cases.assigned_to
      // (an int FK on users) — mobile and web identities join on email.
      const targetWebUser = await db.user
        .findUnique({ where: { email: target.email }, select: { id: true } })
        .catch((e) => {
          console.error('[mobile/recoveries POST] assignee web-user lookup failed:', e);
          return null;
        });
      if (targetWebUser) {
        try {
          await db.breakdownCase.update({
            where: { id: caseId },
            data: { assignedTo: targetWebUser.id },
          });
        } catch (assignErr) {
          console.error('[mobile/recoveries POST] case assignment failed:', assignErr);
        }
      }

      // The dispatch row is what actually puts the case in the target SRT's
      // own assignments queue, so it runs whether or not a web user exists.
      const creatorWebUser = await db.user
        .findUnique({ where: { email: mobileUser.email }, select: { id: true } })
        .catch(() => null);
      try {
        await db.mobileDispatch.upsert({
          where: {
            caseType_caseId_mobileUserId: {
              caseType: 'BREAKDOWN',
              caseId,
              mobileUserId: target.id,
            },
          },
          update: {
            status: 'DISPATCHED',
            dispatchedAt: new Date(),
            cancelledAt: null,
            completedAt: null,
          },
          create: {
            caseType: 'BREAKDOWN',
            caseId,
            mobileUserId: target.id,
            status: 'DISPATCHED',
            dispatchedBy: creatorWebUser?.id ?? null,
          },
        });
      } catch (dispatchErr) {
        console.error('[mobile/recoveries POST] mobile dispatch upsert failed:', dispatchErr);
      }
    }

    // First History entry. recordJobAction takes the actor as plain
    // name/email, so no web user id is needed for the mobile creator.
    try {
      await recordJobAction({
        jobId,
        action: 'JOB_CREATED',
        reason: 'Recovery job created from mobile',
        detail: `BREAKDOWN · ${jobDate}`,
        actorEmail: mobileUser.email,
        actorName: mobileUser.fullName || mobileUser.email,
      });
    } catch (histErr) {
      console.error('[mobile/recoveries POST] job-created history row failed:', histErr);
    }

    return NextResponse.json(
      { success: true, data: { jobId, caseId, detailId, replicated } },
      { status: 201 },
    );
  } catch (error) {
    console.error('[mobile/recoveries POST]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create recovery job' },
      { status: 500 },
    );
  }
}
