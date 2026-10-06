import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';
import { buildCompletedJobAttachments } from '@/server/completedJobAttachments';

/* ----------------------------------------------------------------------------
 * GET /api/detailing/completed/[id]
 *
 * Read-only detail payload for the Job Completed page modal. Mirrors the field
 * set the Command Center shows for a detailing job, plus the claim submission
 * the runner check-in / completion history (who completed it + when), and
 * every photo / attachment captured on the job.
 *
 * The `id` may be either a completed detailing job (fc_detailing_jobs.id) or a
 * resolved recovery case (breakdown_cases.id). Recovery cases have no
 * detailing/claim rows — we return whatever exists and an empty timeline.
 * -------------------------------------------------------------------------- */

function toIso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

type JobRow = {
  id: string;
  vehicle_number: string | null;
  vehicle_model: string | null;
  company: string | null;
  username: string | null;
  contact_number: string | null;
  user_email: string | null;
  address: string | null;
  job_pic: string | null;
  job_scope: string | null;
  job_type: string | null;
  time_slot: string | null;
  job_date: string | null;
  job_time: string | null;
  date_of_actual_detail: string | null;
  detail_id: string | null;
  remarks: string | null;
  action_taken: string | null;
  status: string | null;
  runner_status: string | null;
  task_status: string | null;
  pick_up_by: string | null;
  completed_by: string | null;
  photo_urls: string | null;
  checklist_photos: string | null;
  workshop_scopes: string | null;
  updated_at: Date | string | null;
};

type SubmissionRow = {
  ccr_email: string | null;
  num_details: number | null;
  major_claim_tier: string | null;
  major_claim_amount: number | null;
  trip_allowance_total: number | null;
  approval_status: string | null;
  approved_by: string | null;
  submitted_at: Date | string | null;
  approver_name: string | null;
  approver_email: string | null;
};

type RecoveryRow = {
  id: string;
  vehicle_number: string | null;
  vehicle_model: string | null;
  customer_name: string | null;
  summary: string | null;
  job_pic: string | null;
  recovery_team: string | null;
  reported_at: Date | string | null;
  resolved_at: Date | string | null;
  status: string | null;
};

type TokenRow = {
  token: string;
  runner_name: string | null;
  runner_phone: string | null;
  created_at: Date | string | null;
  revoked_at: Date | string | null;
};

type EventRow = {
  token: string;
  event_type: string;
  status: string | null;
  remarks: string | null;
  created_at: Date | string;
};

type MobileRow = {
  id: string;
  status: string;
  dispatched_at: Date | string;
  acknowledged_at: Date | string | null;
  completed_at: Date | string | null;
  cancelled_at: Date | string | null;
  runner_name: string | null;
  report_submitted_at: Date | string | null;
};

interface TimelineEvent {
  type: string;
  status: string | null;
  remarks: string | null;
  runnerName: string | null;
  createdAt: string | null;
}

interface ReportExpenseRow {
  type: string;
  amount: number;
  billableToCustomer: boolean;
  ccrClaim: boolean;
  forVehicle?: 'USER' | 'REPLACEMENT';
  vehicleNumber?: string;
}

interface ReportSnapshot {
  vepNumber: string | null;
  replacementVepNumber: string | null;
  fuelType: string | null;
  replacementFuelType: string | null;
  replacementVehicle: string | null;
  expenses: ReportExpenseRow[];
}

/** Defensive parse of detailing_reports.vehicle_expenses (mobile-filed JSON). */
function parseReportExpenses(raw: string | null): ReportExpenseRow[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((r): ReportExpenseRow[] => {
      if (typeof r !== 'object' || r === null) return [];
      const rec = r as Record<string, unknown>;
      const type = typeof rec.type === 'string' ? rec.type : '';
      const amount = Number(rec.amount);
      if (!type || !Number.isFinite(amount)) return [];
      const forVehicle = rec.forVehicle === 'USER' || rec.forVehicle === 'REPLACEMENT' ? rec.forVehicle : undefined;
      const vehicleNumber = typeof rec.vehicleNumber === 'string' && rec.vehicleNumber.trim() ? rec.vehicleNumber.trim() : undefined;
      return [{
        type,
        amount,
        billableToCustomer: rec.billableToCustomer === true,
        ccrClaim: rec.ccrClaim === true,
        ...(forVehicle ? { forVehicle } : {}),
        ...(vehicleNumber ? { vehicleNumber } : {}),
      }];
    });
  } catch {
    return [];
  }
}

/**
 * Latest filed mobile report for the job. The VEP / replacement-fuel columns
 * come from scripts/add-report-vep-columns.ts — read in a second query so a
 * database without them still returns the rest.
 */
async function loadReportSnapshot(pool: sql.ConnectionPool, jobId: string): Promise<ReportSnapshot | null> {
  const base = await pool
    .request()
    .input('job_id', sql.VarChar(100), jobId)
    .query<{ id: string; fuel_type: string | null; replacement_vehicle: string | null; vehicle_expenses: string | null }>(`
      SELECT TOP 1 r.id, r.fuel_type, r.replacement_vehicle, r.vehicle_expenses
      FROM detailing_reports r
      WHERE r.detailing_job_id = @job_id
        AND r.supersedes_report_id IS NULL
      ORDER BY r.submitted_at DESC
    `);
  const row = base.recordset[0];
  if (!row) return null;

  let vep = { vep_number: null as string | null, replacement_vep_number: null as string | null, replacement_fuel_type: null as string | null };
  try {
    const res = await pool
      .request()
      .input('id', sql.NVarChar(100), row.id)
      .query<typeof vep>('SELECT vep_number, replacement_vep_number, replacement_fuel_type FROM detailing_reports WHERE id = @id');
    vep = res.recordset[0] ?? vep;
  } catch (err) {
    console.error('[detailing completed] VEP columns unavailable (run scripts/add-report-vep-columns.ts):', err);
  }

  return {
    vepNumber: vep.vep_number ?? null,
    replacementVepNumber: vep.replacement_vep_number ?? null,
    fuelType: row.fuel_type ?? null,
    replacementFuelType: vep.replacement_fuel_type ?? null,
    replacementVehicle: row.replacement_vehicle ?? null,
    expenses: parseReportExpenses(row.vehicle_expenses),
  };
}

const STATUS_TO_RUNNER: Record<string, string> = {
  DISPATCHED: 'TO_START',
  ACK: 'EN_ROUTE',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'DELIVERED',
  CANCELLED: 'ISSUE',
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    await requireModuleView(request, 'detailing');

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });
    }

    const pool = await getReadPool();

    const jobResult = await pool
      .request()
      .input('id', sql.VarChar(100), id)
      .query<JobRow>(`
        SELECT
          j.id, j.vehicle_number, j.vehicle_model, j.company, j.username,
          j.contact_number, j.user_email, j.address, j.job_pic, j.job_scope,
          j.job_type, j.time_slot, j.job_date, j.job_time, j.date_of_actual_detail,
          j.detail_id, j.remarks, j.action_taken, j.status, j.runner_status, j.task_status,
          j.pick_up_by, j.completed_by, j.photo_urls, j.checklist_photos,
          j.workshop_scopes, j.updated_at
        FROM fc_detailing_jobs j
        WHERE j.id = @id
      `);

    const job = jobResult.recordset[0];

    if (!job) {
      // Fall back to a resolved recovery case (different table/columns).
      return await loadRecovery(pool, id);
    }

    // Claim submission (latest by submitted_at if multiple).
    const subResult = await pool
      .request()
      .input('job_id', sql.VarChar(100), id)
      .query<SubmissionRow>(`
        SELECT TOP 1
          s.ccr_email, s.num_details, s.major_claim_tier, s.major_claim_amount,
          s.trip_allowance_total, s.approval_status, s.approved_by, s.submitted_at,
          approver.full_name AS approver_name, approver.email AS approver_email
        FROM fc_runner_submissions s
        LEFT JOIN users approver ON approver.id = s.approved_by
        WHERE s.job_id = @job_id
        ORDER BY s.submitted_at DESC
      `);
    const sub = subResult.recordset[0] ?? null;

    const report = await loadReportSnapshot(pool, id);

    const { runnerName, events } = await loadTimeline(pool, id);

    return NextResponse.json({
      success: true,
      data: {
        source: 'DETAILING',
        completedAt: toIso(job.updated_at),
        job: {
          id: job.id,
          vehicleNumber: job.vehicle_number,
          vehicleModel: job.vehicle_model,
          company: job.company,
          username: job.username,
          contactNumber: job.contact_number,
          userEmail: job.user_email,
          address: job.address,
          jobPic: job.job_pic,
          jobScope: job.job_scope,
          jobType: job.job_type,
          timeSlot: job.time_slot,
          jobDate: job.job_date,
          jobTime: job.job_time,
          dateOfActualDetail: job.date_of_actual_detail,
          detailId: job.detail_id,
          remarks: job.remarks,
          actionTaken: job.action_taken ?? null,
          status: job.status,
          runnerStatus: job.runner_status,
          taskStatus: job.task_status,
          pickUpBy: job.pick_up_by,
        },
        report,
        submission: sub
          ? {
              ccrEmail: sub.ccr_email,
              numDetails: sub.num_details,
              majorClaimTier: sub.major_claim_tier,
              majorClaimAmount: sub.major_claim_amount != null ? Number(sub.major_claim_amount) : null,
              tripAllowanceTotal: sub.trip_allowance_total != null ? Number(sub.trip_allowance_total) : null,
              approvalStatus: sub.approval_status,
              submittedAt: toIso(sub.submitted_at),
              approvedByName: sub.approver_name,
              approvedByEmail: sub.approver_email,
            }
          : null,
        // Actual completer (stamped at completion) wins over the dispatched
        // runner's name — a web completion is NOT the runner's work.
        completedBy: job.completed_by ?? null,
        runnerName,
        events,
        attachments: buildCompletedJobAttachments(job),
      },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[detailing completed] failed:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load job detail' },
      { status: 500 },
    );
  }
}

/** Resolved recovery case — minimal detailing-shaped payload, no claim/timeline. */
async function loadRecovery(
  pool: Awaited<ReturnType<typeof getReadPool>>,
  id: string,
): Promise<NextResponse> {
  const recResult = await pool
    .request()
    .input('id', sql.VarChar(100), id)
    .query<RecoveryRow>(`
      SELECT
        b.id,
        v.vehicle_number AS vehicle_number,
        v.model AS vehicle_model,
        b.customer_name,
        b.summary,
        COALESCE(u.full_name, b.assigned_cce) AS job_pic,
        b.recovery_team,
        b.reported_at,
        b.resolved_at,
        b.status
      FROM breakdown_cases b
      INNER JOIN vehicles v ON v.id = b.vehicle_id
      LEFT JOIN users u ON u.id = b.assigned_to
      WHERE b.id = @id
    `);

  const rec = recResult.recordset[0];
  if (!rec) {
    return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    data: {
      source: 'RECOVERY',
      completedAt: toIso(rec.resolved_at),
      job: {
        id: rec.id,
        vehicleNumber: rec.vehicle_number,
        vehicleModel: rec.vehicle_model,
        company: rec.customer_name,
        username: null,
        contactNumber: null,
        userEmail: null,
        address: null,
        jobPic: rec.job_pic,
        jobScope: rec.summary,
        jobType: 'Recovery',
        timeSlot: null,
        jobDate: toIso(rec.reported_at),
        jobTime: null,
        dateOfActualDetail: null,
        detailId: null,
        remarks: null,
        status: rec.status,
        runnerStatus: null,
        taskStatus: null,
        pickUpBy: rec.recovery_team,
      },
      submission: null,
      runnerName: rec.recovery_team,
      events: [],
      attachments: { urls: [], captions: {} },
    },
  });
}

/** Runner check-in/completion history — web tokens + mobile dispatches. */
async function loadTimeline(
  pool: Awaited<ReturnType<typeof getReadPool>>,
  jobId: string,
): Promise<{ runnerName: string | null; events: TimelineEvent[] }> {
  const tokensResult = await pool
    .request()
    .input('job_id', sql.VarChar(100), jobId)
    .query<TokenRow>(`
      SELECT token, runner_name, runner_phone, created_at, revoked_at
      FROM fc_runner_tokens
      WHERE job_id = @job_id
      ORDER BY created_at DESC
    `);
  const tokens = tokensResult.recordset;

  const runnerByToken = new Map<string, string | null>(tokens.map((t) => [t.token, t.runner_name]));

  const events: TimelineEvent[] = [];

  if (tokens.length > 0) {
    const eventsResult = await pool
      .request()
      .input('job_id', sql.VarChar(100), jobId)
      .query<EventRow>(`
        SELECT e.token, e.event_type, e.status, e.remarks, e.created_at
        FROM fc_runner_token_events e
        INNER JOIN fc_runner_tokens t ON t.token = e.token
        WHERE t.job_id = @job_id
        ORDER BY e.created_at ASC
      `);
    for (const e of eventsResult.recordset) {
      events.push({
        type: e.event_type,
        status: e.status,
        remarks: e.remarks,
        runnerName: runnerByToken.get(e.token) ?? null,
        createdAt: toIso(e.created_at),
      });
    }
  }

  // Mobile app dispatches — synthesize equivalent events for the timeline.
  const mobileResult = await pool
    .request()
    .input('case_id', sql.NVarChar(100), jobId)
    .query<MobileRow>(`
      SELECT
        md.id, md.status, md.dispatched_at, md.acknowledged_at,
        md.completed_at, md.cancelled_at,
        mu.full_name AS runner_name,
        dr.submitted_at AS report_submitted_at
      FROM fc_mobile_dispatches md
      LEFT JOIN mobile_users mu ON mu.id = md.mobile_user_id
      OUTER APPLY (
        -- The original filing: amendment rows (supersedes_report_id set) are
        -- excluded so the timeline keeps the first submit time.
        SELECT TOP 1 submitted_at
        FROM detailing_reports r
        WHERE r.detailing_job_id = md.case_id
          AND r.mobile_user_id = md.mobile_user_id
          AND r.supersedes_report_id IS NULL
        ORDER BY r.submitted_at DESC
      ) dr
      WHERE md.case_type = 'DETAILING' AND md.case_id = @case_id
      ORDER BY md.dispatched_at DESC
    `);

  for (const m of mobileResult.recordset) {
    const name = m.runner_name ? `${m.runner_name} (Mobile)` : 'Mobile runner';
    events.push({ type: 'MOBILE_DISPATCHED', status: null, remarks: 'Dispatched to mobile app', runnerName: name, createdAt: toIso(m.dispatched_at) });
    if (m.acknowledged_at) events.push({ type: 'MOBILE_ACK', status: null, remarks: 'Runner opened job', runnerName: name, createdAt: toIso(m.acknowledged_at) });
    if (m.report_submitted_at) events.push({ type: 'REPORT_SUBMITTED', status: null, remarks: 'Detailing form submitted', runnerName: name, createdAt: toIso(m.report_submitted_at) });
    if (m.completed_at) events.push({ type: 'MOBILE_COMPLETED', status: STATUS_TO_RUNNER.COMPLETED, remarks: 'Job completed', runnerName: name, createdAt: toIso(m.completed_at) });
    if (m.cancelled_at) events.push({ type: 'MOBILE_CANCELLED', status: null, remarks: 'Mobile dispatch cancelled', runnerName: name, createdAt: toIso(m.cancelled_at) });
  }

  // "Who completed it" — prefer the most recent runner name we have.
  const runnerName =
    mobileResult.recordset[0]?.runner_name
      ? `${mobileResult.recordset[0].runner_name} (Mobile)`
      : tokens[0]?.runner_name ?? null;

  return { runnerName, events };
}
