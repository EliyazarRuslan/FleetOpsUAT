import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { pushRunnerUpdate } from '@/server/events';
import { callerMayStartRecoveryJob } from '@/server/recoveries/recoveryStartGate';

/**
 * POST /api/mobile/assignments/[id]/check-in
 *
 * Runner check-in from the mobile-web app (`/m`). The CCR taps Start on a
 * job; it is marked IN_PROGRESS and a check-in event is appended to the
 * runner timeline (surfaced in the CCE "CCR/SRT Progress" panel).
 *
 * Auth: mobile bearer JWT (NOT the runner token cookie). The account login
 * is the identity gate — the legacy per-job 4-digit PIN was retired
 * (2026-07-28); accounts already authenticate via password/SSO.
 *
 * Steps:
 *   1. Resolve the mobile user (401 if unauthenticated).
 *   2. Find the latest non-revoked dispatched runner token for this job
 *      (absent for self-accepted pool jobs — event logging is skipped).
 *   3. Append a STATUS_CHANGE(IN_PROGRESS) event; bump submissions.
 *   4. Best-effort flip fc_detailing_jobs to IN_PROGRESS and stamp the
 *      checker-inner's name into pick_up_by (only when currently blank, so a
 *      planner-assigned runner is never overwritten).
 *   5. Best-effort socket emit for live CCE updates.
 */

type UserRow = {
  full_name: string | null;
};

type TokenRow = {
  token: string;
};

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    // 1. Authenticate the mobile user.
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 },
      );
    }

    const { id } = await params;

    // Resolve the display name from the web user record.
    const readPool = await getReadPool();
    const startGate = await callerMayStartRecoveryJob(readPool, id, {
      id: mobileUser.id,
      email: mobileUser.email,
      fullName: mobileUser.fullName,
    });
    if (startGate.isRecoveryLane && !startGate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: 'Only the assigned SRT can start this job — open it to view, or wait for No. 1 to assign you',
        },
        { status: 403 },
      );
    }
    const userResult = await readPool
      .request()
      .input('email', sql.VarChar(256), mobileUser.email.toLowerCase())
      .query<UserRow>(`
        SELECT TOP 1 full_name
        FROM users
        WHERE LOWER(email) = @email
      `);
    const userRow = userResult.recordset[0];

    // 2. Find the latest dispatched runner token for this job.
    const pool = await getPool();
    const tokenResult = await pool
      .request()
      .input('id', sql.VarChar(100), id)
      .query<TokenRow>(`
        SELECT TOP 1 token
        FROM fc_runner_tokens
        WHERE job_id = @id AND revoked_at IS NULL
        ORDER BY created_at DESC
      `);

    // Token is OPTIONAL: self-accepted pool jobs were never dispatched via
    // "Send to CCR/SRT", so no fc_runner_tokens row exists. The token only
    // feeds the CCE tracker timeline — when absent we skip the event logging
    // and still perform the job transition below.
    const token = tokenResult.recordset[0]?.token ?? null;

    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      null;
    const ua = request.headers.get('user-agent') || null;
    const checkedInBy = userRow?.full_name || mobileUser.fullName || mobileUser.email;

    if (token) {
      // 3a. STATUS_CHANGE → IN_PROGRESS event.
      await pool
        .request()
        .input('token', sql.VarChar(100), token)
        .input('event_type', sql.VarChar(20), 'STATUS_CHANGE')
        .input('status', sql.VarChar(20), 'IN_PROGRESS')
        .input('remarks', sql.NVarChar(1000), `Checked in: ${checkedInBy}`)
        .input('ip', sql.VarChar(64), ip)
        .input('user_agent', sql.NVarChar(500), ua)
        .query(`
          INSERT INTO fc_runner_token_events (
            token, event_type, status, remarks, photo_url, ip, user_agent, created_at
          )
          VALUES (
            @token, @event_type, @status, @remarks, NULL, @ip, @user_agent, GETDATE()
          )
        `);

      // 3b. Bump submissions counter.
      await pool
        .request()
        .input('token', sql.VarChar(100), token)
        .query(`
          UPDATE fc_runner_tokens
          SET submissions = ISNULL(submissions, 0) + 1
          WHERE token = @token
        `);
    }

    // 4. Best-effort: flip the detailing job to IN_PROGRESS and record who
    // picked it up. pick_up_by feeds the Command Center "PICK UP BY" field —
    // only fill it when blank so later transitions never clobber an existing
    // assignment. Status guard: never clobber WORKSHOP / READY_RETURN /
    // COMPLETED / etc. A late or replayed check-in (offline queue, double
    // Start) used to force IN_PROGRESS after "Completed Job" had already
    // advanced the job to WORKSHOP — planner stuck on In Progress with the
    // pair done. Harmless no-op if the id belongs to a breakdown case instead.
    try {
      await pool
        .request()
        .input('id', sql.VarChar(100), id)
        .input('pickUpBy', sql.NVarChar(255), checkedInBy)
        .query(`
          UPDATE fc_detailing_jobs
          SET runner_status = 'IN_PROGRESS',
              status = 'IN_PROGRESS',
              pick_up_by = CASE
                WHEN pick_up_by IS NULL OR LTRIM(RTRIM(pick_up_by)) = '' THEN @pickUpBy
                ELSE pick_up_by
              END,
              updated_at = GETDATE()
          WHERE id = @id
            AND (
              status IS NULL
              OR LTRIM(RTRIM(status)) = ''
              OR UPPER(LTRIM(RTRIM(status))) IN ('PENDING', 'IN_PROGRESS')
            )
        `);
    } catch (jobErr) {
      console.error('[mobile check-in] detailing job update failed:', jobErr);
    }

    // 5. Best-effort socket emit for live CCE "Runner Progress" updates
    // (token-scoped — skipped for undispatched pool jobs).
    try {
      if (token) {
        pushRunnerUpdate({
          jobId: id,
          token,
          status: 'IN_PROGRESS',
          createdAt: new Date().toISOString(),
        });
      }
    } catch (emitErr) {
      console.error('[mobile check-in] event emit failed:', emitErr);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[mobile check-in] failed:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to check in' },
      { status: 500 },
    );
  }
}
