import { plainText } from '@/lib/plainText';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getPool, sql } from '@/lib/db';
import { getUserFromRequest } from '@/lib/auth';
import { pushRunnerUpdate } from '@/server/events';

type TokenRow = {
  token: string;
  job_id: string;
  job_type: string | null;
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
};

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/u;
const dateRe = /^\d{4}-\d{2}-\d{2}$/u;

const breakdownSchema = z.object({
  activationDate: z.string().regex(dateRe, 'YYYY-MM-DD').optional(),
  activationTime: z.string().regex(timeRe, 'HH:MM').optional(),
  callTakenBy: z.string().max(200).optional(),
  jobType: z.enum(['ACCIDENT', 'BREAKDOWN']).optional(),
  location: plainText(500).optional(),
  breakdownDetails: z.string().max(2000).optional(),
  remarks: z.string().max(1000).optional(),
  vehicleNumber: z.string().max(50).optional(),
  vehicleModel: z.string().max(200).optional(),
  company: z.string().max(255).optional(),
  callerName: z.string().max(200).optional(),
  callerHp: z.string().max(50).optional(),
  needsReplacement: z.boolean().optional(),
  workshop: z.string().max(255).optional(),
  accidentTo: z.string().max(255).optional(),
  towingVendor: z.string().max(255).optional(),
  towPhone: z.string().max(50).optional(),
});

function isExpired(expiresAt: Date | string | null): boolean {
  if (!expiresAt) return false;
  const exp = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  return exp.getTime() <= Date.now();
}

export async function POST(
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

    // Optional CCR email auto-pull from FleetOps JWT
    const fleetUser = await getUserFromRequest(request);
    const ccrEmail = fleetUser?.email ?? null;

    const body = await request.json().catch(() => null);
    const parsed = breakdownSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 400 },
      );
    }
    const c = parsed.data;

    const pool = await getPool();

    // Validate token
    const tokenResult = await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .query<TokenRow>(`
        SELECT token, job_id, job_type, expires_at, revoked_at
        FROM fc_runner_tokens
        WHERE token = @token
      `);
    const tokenRow = tokenResult.recordset[0];
    if (!tokenRow)
      return NextResponse.json({ success: false, error: 'Token not found' }, { status: 404 });
    if (tokenRow.revoked_at)
      return NextResponse.json({ success: false, error: 'Token revoked' }, { status: 403 });
    if (isExpired(tokenRow.expires_at))
      return NextResponse.json({ success: false, error: 'Token expired' }, { status: 403 });
    if ((tokenRow.job_type ?? '').toUpperCase() !== 'BREAKDOWN') {
      return NextResponse.json(
        { success: false, error: 'Token is not for a breakdown job' },
        { status: 400 },
      );
    }

    // Unique per breakdown_id (409 on duplicate).
    const dup = await pool
      .request()
      .input('breakdown_id', sql.NVarChar(100), tokenRow.job_id)
      .query(`SELECT TOP 1 id FROM fc_breakdown_submissions WHERE breakdown_id = @breakdown_id`);
    if (dup.recordset[0]) {
      return NextResponse.json(
        { success: false, error: 'Breakdown report already submitted for this case' },
        { status: 409 },
      );
    }

    const insertReq = pool.request();
    insertReq.input('token', sql.VarChar(100), token);
    insertReq.input('breakdown_id', sql.NVarChar(100), tokenRow.job_id);
    insertReq.input('activation_date', sql.Date, c.activationDate ?? null);
    insertReq.input('activation_time', sql.VarChar(5), c.activationTime ?? null);
    insertReq.input('call_taken_by', sql.NVarChar(200), c.callTakenBy ?? null);
    insertReq.input('job_type', sql.VarChar(20), c.jobType ?? null);
    insertReq.input('location', sql.NVarChar(500), c.location ?? null);
    insertReq.input('breakdown_details', sql.NVarChar(2000), c.breakdownDetails ?? null);
    insertReq.input('remarks', sql.NVarChar(1000), c.remarks ?? null);
    insertReq.input('vehicle_number', sql.VarChar(50), c.vehicleNumber ?? null);
    insertReq.input('vehicle_model', sql.NVarChar(200), c.vehicleModel ?? null);
    insertReq.input('company', sql.NVarChar(255), c.company ?? null);
    insertReq.input('caller_name', sql.NVarChar(200), c.callerName ?? null);
    insertReq.input('caller_hp', sql.VarChar(50), c.callerHp ?? null);
    insertReq.input(
      'needs_replacement',
      sql.Bit,
      c.needsReplacement == null ? null : c.needsReplacement,
    );
    insertReq.input('workshop', sql.NVarChar(255), c.workshop ?? null);
    insertReq.input('accident_to', sql.NVarChar(255), c.accidentTo ?? null);
    insertReq.input('towing_vendor', sql.NVarChar(255), c.towingVendor ?? null);
    insertReq.input('tow_phone', sql.VarChar(50), c.towPhone ?? null);
    insertReq.input('ccr_email', sql.VarChar(255), ccrEmail);

    const insertResult = await insertReq.query<{ id: number }>(`
      INSERT INTO fc_breakdown_submissions (
        token, breakdown_id, activation_date, activation_time, call_taken_by,
        job_type, location, breakdown_details, remarks, vehicle_number,
        vehicle_model, company, caller_name, caller_hp, needs_replacement,
        workshop, accident_to, towing_vendor, tow_phone, ccr_email
      )
      OUTPUT INSERTED.id
      VALUES (
        @token, @breakdown_id, @activation_date, @activation_time, @call_taken_by,
        @job_type, @location, @breakdown_details, @remarks, @vehicle_number,
        @vehicle_model, @company, @caller_name, @caller_hp, @needs_replacement,
        @workshop, @accident_to, @towing_vendor, @tow_phone, @ccr_email
      )
    `);
    const submissionId = insertResult.recordset[0]?.id;
    if (!submissionId) {
      return NextResponse.json(
        { success: false, error: 'Submission insert returned no id' },
        { status: 500 },
      );
    }

    // SUBMITTED event for audit/timeline.
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      null;
    const ua = request.headers.get('user-agent') || null;
    await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .input('event_type', sql.VarChar(30), 'SUBMITTED')
      .input('status', sql.VarChar(30), 'BREAKDOWN_SUBMITTED')
      .input('ip', sql.VarChar(64), ip)
      .input('user_agent', sql.NVarChar(500), ua)
      .query(`
        INSERT INTO fc_runner_token_events (
          token, event_type, status, remarks, photo_url, ip, user_agent, created_at
        )
        VALUES (
          @token, @event_type, @status, NULL, NULL, @ip, @user_agent, GETDATE()
        )
      `);

    try {
      pushRunnerUpdate({
        jobId: tokenRow.job_id,
        token,
        status: 'BREAKDOWN_SUBMITTED',
        createdAt: new Date().toISOString(),
      });
    } catch (emitErr) {
      console.error('[submit-breakdown] socket emit failed:', emitErr);
    }

    return NextResponse.json({
      success: true,
      data: {
        submissionId,
        approvalStatus: 'PENDING',
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Submit failed',
      },
      { status: 500 },
    );
  }
}
