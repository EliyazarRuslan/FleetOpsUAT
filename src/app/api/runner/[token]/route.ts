import { NextRequest, NextResponse } from 'next/server';
import { getPool, sql } from '@/lib/db';
import { getDb } from '@/server/db';

type TokenRow = {
  token: string;
  job_id: string;
  job_type: string | null;
  runner_name: string | null;
  runner_phone: string | null;
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
};

type JobRow = {
  vehicle_number: string | null;
  vehicle_model: string | null;
  company: string | null;
  address: string | null;
  job_time: string | null;
  job_scope: string | null;
  pick_up_by: string | null;
  time_slot: string | null;
  runner_status: string | null;
  job_date: string | null;
  detail_id: string | null;
  job_pic: string | null;
  job_timing: string | null;
  username: string | null;
  contact_number: string | null;
  user_email: string | null;
  rpl_veh_location: string | null;
  replacement_vehicle: string | null;
  replacement_vehicle_model: string | null;
  remarks: string | null;
  workshop_preference: string | null;
};

type SubmissionRow = {
  id: number;
  start_time: string | null;
  end_time: string | null;
  num_details: number | null;
  major_claim_tier: string | null;
  major_claim_amount: number | null;
  trip_allowance_total: number | null;
  obu_number: string | null;
  mileage: number | null;
  veh_expense_declared: boolean | number;
  veh_expense_amount: number | null;
  veh_expense_remarks: string | null;
  rpl_expense_declared: boolean | number;
  rpl_expense_amount: number | null;
  rpl_expense_remarks: string | null;
  rpl_veh_location_final: string | null;
  rpl_cleanliness: string | null;
  ccr_email: string | null;
  approval_status: string;
  rejection_reason: string | null;
  submitted_at: Date | string;
};

type BreakdownSubmissionRow = {
  id: number;
  activation_date: Date | string | null;
  activation_time: string | null;
  call_taken_by: string | null;
  job_type: string | null;
  location: string | null;
  breakdown_details: string | null;
  remarks: string | null;
  vehicle_number: string | null;
  vehicle_model: string | null;
  company: string | null;
  caller_name: string | null;
  caller_hp: string | null;
  needs_replacement: boolean | number | null;
  workshop: string | null;
  accident_to: string | null;
  towing_vendor: string | null;
  tow_phone: string | null;
  ccr_email: string | null;
  approval_status: string;
  rejection_reason: string | null;
  submitted_at: Date | string;
};

type EventRow = {
  event_type: string;
  status: string | null;
  remarks: string | null;
  photo_url: string | null;
  created_at: Date | string;
};

const TIME_SLOT_LABELS: Record<string, string> = {
  '0930': '0930 - 1000',
  '1130': '1130 - 1200',
  '1330': '1330 - 1400',
  OPEN_RENTAL: 'Open Rental',
  CLOSE_RENTAL: 'Close Rental',
  SAFEKEEPING: 'Safekeeping Vehicle',
  RETURNS: 'Open / Close Rental',
  TEST_DRIVE: 'Test Drive / Self Drive',
  WAITLIST: 'Wait List',
};

function toIso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function toDateIso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function isExpired(expiresAt: Date | string | null): boolean {
  if (!expiresAt) return false;
  const exp = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  return exp.getTime() <= Date.now();
}

async function logViewedEvent(
  request: NextRequest,
  token: string,
): Promise<void> {
  const pool = await getPool();
  try {
    const lastViewed = await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .query<{ created_at: Date | string }>(`
        SELECT TOP 1 created_at
        FROM fc_runner_token_events
        WHERE token = @token AND event_type = 'VIEWED'
        ORDER BY created_at DESC
      `);

    const last = lastViewed.recordset[0]?.created_at ?? null;
    const shouldLog = !last || Date.now() - new Date(last).getTime() > 60_000;
    if (!shouldLog) return;

    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      null;
    const ua = request.headers.get('user-agent') || null;

    await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .input('event_type', sql.VarChar(20), 'VIEWED')
      .input('ip', sql.VarChar(64), ip)
      .input('user_agent', sql.NVarChar(500), ua)
      .query(`
        INSERT INTO fc_runner_token_events (
          token, event_type, status, remarks, photo_url, ip, user_agent, created_at
        )
        VALUES (
          @token, @event_type, NULL, NULL, NULL, @ip, @user_agent, GETDATE()
        )
      `);
  } catch (viewErr) {
    console.error('[runner GET] VIEWED log failed:', viewErr);
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
): Promise<NextResponse> {
  try {
    const { token } = await params;

    // Cookie-gate: rt_<token> must equal the token value
    const cookieName = `rt_${token}`;
    const cookieValue = request.cookies.get(cookieName)?.value;
    if (!cookieValue || cookieValue !== token) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized — verify PIN first' },
        { status: 401 },
      );
    }

    const pool = await getPool();

    const tokenResult = await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .query<TokenRow>(`
        SELECT token, job_id, job_type, runner_name, runner_phone, expires_at, revoked_at
        FROM fc_runner_tokens
        WHERE token = @token
      `);

    const tokenRow = tokenResult.recordset[0];
    if (!tokenRow) {
      return NextResponse.json(
        { success: false, error: 'Token not found' },
        { status: 404 },
      );
    }
    if (tokenRow.revoked_at) {
      return NextResponse.json(
        { success: false, error: 'Token revoked' },
        { status: 403 },
      );
    }
    if (isExpired(tokenRow.expires_at)) {
      return NextResponse.json(
        { success: false, error: 'Token expired' },
        { status: 403 },
      );
    }

    const jobType = (tokenRow.job_type ?? 'DETAILING').toUpperCase();

    const eventsResult = await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .query<EventRow>(`
        SELECT event_type, status, remarks, photo_url, created_at
        FROM fc_runner_token_events
        WHERE token = @token
        ORDER BY created_at ASC
      `);

    // Throttled VIEWED logging — fire-and-forget, non-blocking.
    await logViewedEvent(request, token);

    // ---------------------------------------------------------------- BREAKDOWN
    if (jobType === 'BREAKDOWN') {
      const db = getDb();
      const brk = await db.breakdownCase.findUnique({
        where: { id: tokenRow.job_id },
        include: {
          vehicle: {
            select: {
              vehicleNumber: true,
              model: true,
              customerName: true,
            },
          },
        },
      });
      if (!brk) {
        return NextResponse.json(
          { success: false, error: 'Breakdown case not found' },
          { status: 404 },
        );
      }

      const existingResult = await pool
        .request()
        .input('breakdown_id', sql.NVarChar(100), tokenRow.job_id)
        .query<BreakdownSubmissionRow>(`
          SELECT id, activation_date, activation_time, call_taken_by, job_type,
                 location, breakdown_details, remarks, vehicle_number, vehicle_model,
                 company, caller_name, caller_hp, needs_replacement, workshop,
                 accident_to, towing_vendor, tow_phone, ccr_email,
                 approval_status, rejection_reason, submitted_at
          FROM fc_breakdown_submissions
          WHERE breakdown_id = @breakdown_id
        `);
      const ex = existingResult.recordset[0];
      const existingBreakdownSubmission = ex
        ? {
            id: ex.id,
            activationDate: toDateIso(ex.activation_date),
            activationTime: ex.activation_time,
            callTakenBy: ex.call_taken_by,
            jobType: ex.job_type,
            location: ex.location,
            breakdownDetails: ex.breakdown_details,
            remarks: ex.remarks,
            vehicleNumber: ex.vehicle_number,
            vehicleModel: ex.vehicle_model,
            company: ex.company,
            callerName: ex.caller_name,
            callerHp: ex.caller_hp,
            needsReplacement:
              ex.needs_replacement == null ? null : Boolean(ex.needs_replacement),
            workshop: ex.workshop,
            accidentTo: ex.accident_to,
            towingVendor: ex.towing_vendor,
            towPhone: ex.tow_phone,
            ccrEmail: ex.ccr_email,
            approvalStatus: ex.approval_status,
            rejectionReason: ex.rejection_reason,
            submittedAt: toIso(ex.submitted_at),
          }
        : null;

      return NextResponse.json({
        success: true,
        data: {
          jobType: 'BREAKDOWN',
          breakdownCase: {
            id: brk.id,
            vehicleNumber: brk.vehicle?.vehicleNumber ?? null,
            vehicleModel: brk.vehicle?.model ?? null,
            company: brk.vehicle?.customerName ?? null,
            summary: brk.summary,
            severity: brk.severity,
            urgency: brk.urgency,
            status: brk.status,
            location: brk.location,
            towRequired: brk.towRequired,
            workshopName: brk.workshopName,
            customerName: brk.customerName,
            customerPhone: brk.customerPhone,
            reportedAt: toIso(brk.reportedAt),
            resolvedAt: toIso(brk.resolvedAt),
          },
          events: eventsResult.recordset.map((e) => ({
            eventType: e.event_type,
            status: e.status,
            remarks: e.remarks,
            photoUrl: e.photo_url,
            createdAt: toIso(e.created_at),
          })),
          expiresAt: toIso(tokenRow.expires_at),
          existingBreakdownSubmission,
        },
      });
    }

    // ---------------------------------------------------------------- DETAILING
    const jobResult = await pool
      .request()
      .input('id', sql.VarChar(100), tokenRow.job_id)
      .query<JobRow>(`
        SELECT
          j.vehicle_number, j.vehicle_model, j.company, j.address,
          j.job_time, j.job_scope, j.pick_up_by, j.time_slot, j.runner_status,
          j.job_date, j.detail_id, j.job_pic, j.job_timing,
          j.username, j.contact_number, j.user_email,
          j.rpl_veh_location, j.replacement_vehicle, j.replacement_vehicle_model,
          j.remarks,
          v.workshop_preference
        FROM fc_detailing_jobs j
        LEFT JOIN vehicles v ON UPPER(LTRIM(RTRIM(v.vehicle_number))) = UPPER(LTRIM(RTRIM(j.vehicle_number)))
        WHERE j.id = @id
      `);

    const jobRow = jobResult.recordset[0];
    if (!jobRow) {
      return NextResponse.json(
        { success: false, error: 'Detailing job not found' },
        { status: 404 },
      );
    }

    // Load existing submission (if any) for locked/readonly UI.
    const subResult = await pool
      .request()
      .input('job_id', sql.NVarChar(100), tokenRow.job_id)
      .query<SubmissionRow>(`
        SELECT id, start_time, end_time, num_details, major_claim_tier,
               major_claim_amount, trip_allowance_total, obu_number, mileage,
               veh_expense_declared, veh_expense_amount, veh_expense_remarks,
               rpl_expense_declared, rpl_expense_amount, rpl_expense_remarks,
               rpl_veh_location_final, rpl_cleanliness, ccr_email,
               approval_status, rejection_reason, submitted_at
        FROM fc_runner_submissions
        WHERE job_id = @job_id
      `);
    const sub = subResult.recordset[0];
    const existingSubmission = sub
      ? {
          id: sub.id,
          startTime: sub.start_time,
          endTime: sub.end_time,
          numDetails: sub.num_details,
          majorClaimTier: sub.major_claim_tier,
          majorClaimAmount: sub.major_claim_amount != null ? Number(sub.major_claim_amount) : null,
          tripAllowanceTotal: sub.trip_allowance_total != null ? Number(sub.trip_allowance_total) : null,
          obuNumber: sub.obu_number,
          mileage: sub.mileage,
          vehExpenseDeclared: Boolean(sub.veh_expense_declared),
          vehExpenseAmount: sub.veh_expense_amount != null ? Number(sub.veh_expense_amount) : null,
          vehExpenseRemarks: sub.veh_expense_remarks,
          rplExpenseDeclared: Boolean(sub.rpl_expense_declared),
          rplExpenseAmount: sub.rpl_expense_amount != null ? Number(sub.rpl_expense_amount) : null,
          rplExpenseRemarks: sub.rpl_expense_remarks,
          rplVehLocationFinal: sub.rpl_veh_location_final,
          rplCleanliness: sub.rpl_cleanliness,
          ccrEmail: sub.ccr_email,
          approvalStatus: sub.approval_status,
          rejectionReason: sub.rejection_reason,
          submittedAt: toIso(sub.submitted_at),
        }
      : null;

    return NextResponse.json({
      success: true,
      data: {
        jobType: 'DETAILING',
        job: {
          vehicleNumber: jobRow.vehicle_number,
          vehicleModel: jobRow.vehicle_model,
          company: jobRow.company,
          address: jobRow.address,
          jobTime: jobRow.job_time,
          jobScope: jobRow.job_scope,
          pickUpBy: jobRow.pick_up_by,
          timeSlotLabel:
            (jobRow.time_slot && TIME_SLOT_LABELS[jobRow.time_slot]) ||
            jobRow.time_slot ||
            null,
          // Prefill fields for claim form
          jobDate: jobRow.job_date,
          detailId: jobRow.detail_id,
          jobPic: jobRow.job_pic,
          jobTiming: jobRow.job_timing,
          username: jobRow.username,
          contactNumber: jobRow.contact_number,
          userEmail: jobRow.user_email,
          rplVehLocation: jobRow.rpl_veh_location,
          replacementVehicle: jobRow.replacement_vehicle,
          replacementVehicleModel: jobRow.replacement_vehicle_model,
          remarks: jobRow.remarks,
          workshopPreference: jobRow.workshop_preference,
        },
        status: jobRow.runner_status,
        events: eventsResult.recordset.map((e) => ({
          eventType: e.event_type,
          status: e.status,
          remarks: e.remarks,
          photoUrl: e.photo_url,
          createdAt: toIso(e.created_at),
        })),
        expiresAt: toIso(tokenRow.expires_at),
        existingSubmission,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to load runner job',
      },
      { status: 500 },
    );
  }
}
