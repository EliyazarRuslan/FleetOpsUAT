import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { pushRunnerUpdate } from '@/server/events';

/**
 * POST /api/mobile/assignments/[id]/check-in
 *
 * Runner check-in from the mobile-web app (`/m`). The CCR taps a job, enters
 * their PERSONAL 4-digit PIN, and the job is marked IN_PROGRESS while a
 * check-in event is appended to the runner timeline (surfaced in the CCE
 * "Runner Progress" panel).
 *
 * Auth: mobile bearer JWT (NOT the runner token cookie). The PIN is the web
 * `users.pin_hash` (bcrypt, rounds 12) keyed by the user's email — the mobile
 * user's email matches the web user's email.
 *
 * Steps:
 *   1. Resolve the mobile user (401 if unauthenticated).
 *   2. Validate a 4-digit PIN body (400 on bad input).
 *   3. Look up the web user's pin_hash by email (400 if unset).
 *   4. bcrypt.compare the PIN (401 on mismatch).
 *   5. Find the latest non-revoked dispatched runner token for this job
 *      (400 if the job was never dispatched).
 *   6. Append VERIFIED + STATUS_CHANGE(IN_PROGRESS) events; bump submissions.
 *   7. Best-effort flip fc_detailing_jobs to IN_PROGRESS and stamp the
 *      checker-inner's name into pick_up_by (only when currently blank, so a
 *      planner-assigned runner is never overwritten).
 *   8. Best-effort socket emit for live CCE updates.
 */

const checkInSchema = z.object({
  // Optional: once a user has verified their PIN on any job, later check-ins
  // from the same account skip the prompt (mobile_users.pin_verified_at).
  pin: z.string().regex(/^\d{4}$/u, 'PIN must be 4 digits').optional(),
});

type UserRow = {
  pin_hash: string | null;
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

    // 2. Validate the path id + body PIN.
    const { id } = await params;

    const body = await request.json().catch(() => null);
    const parsed = checkInSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid PIN' },
        { status: 400 },
      );
    }
    const { pin } = parsed.data;

    // 3. Look up the web user's PIN by email.
    const readPool = await getReadPool();
    const userResult = await readPool
      .request()
      .input('email', sql.VarChar(256), mobileUser.email.toLowerCase())
      .query<UserRow>(`
        SELECT TOP 1 pin_hash, full_name
        FROM users
        WHERE LOWER(email) = @email
      `);

    const userRow = userResult.recordset[0];

    // 4. Verify the PIN — once per account. After the first successful PIN
    // check, mobile_users.pin_verified_at is stamped and later check-ins from
    // this account skip the prompt entirely.
    const verifiedResult = await readPool
      .request()
      .input('mobileUserId', sql.NVarChar(100), mobileUser.id)
      .query<{ pin_verified_at: Date | null }>(
        `SELECT pin_verified_at FROM mobile_users WHERE id = @mobileUserId`,
      );
    const alreadyVerified = Boolean(verifiedResult.recordset[0]?.pin_verified_at);

    if (!alreadyVerified) {
      if (!pin) {
        return NextResponse.json(
          { success: false, error: 'PIN required', code: 'PIN_REQUIRED' },
          { status: 401 },
        );
      }
      if (!userRow || !userRow.pin_hash) {
        return NextResponse.json(
          {
            success: false,
            error: 'No check-in PIN set for your account. Ask an admin to set one.',
          },
          { status: 400 },
        );
      }
      const matches = await bcrypt.compare(pin, userRow.pin_hash);
      if (!matches) {
        return NextResponse.json(
          { success: false, error: 'Incorrect PIN' },
          { status: 401 },
        );
      }
      const writePool = await getPool();
      await writePool
        .request()
        .input('mobileUserId', sql.NVarChar(100), mobileUser.id)
        .query(`UPDATE mobile_users SET pin_verified_at = GETDATE() WHERE id = @mobileUserId`);
    }

    // 5. Find the latest dispatched runner token for this job.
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
      // 6a. VERIFIED event.
      await pool
        .request()
        .input('token', sql.VarChar(100), token)
        .input('event_type', sql.VarChar(20), 'VERIFIED')
        .input('remarks', sql.NVarChar(1000), 'Checked in via mobile app')
        .input('ip', sql.VarChar(64), ip)
        .input('user_agent', sql.NVarChar(500), ua)
        .query(`
          INSERT INTO fc_runner_token_events (
            token, event_type, status, remarks, photo_url, ip, user_agent, created_at
          )
          VALUES (
            @token, @event_type, NULL, @remarks, NULL, @ip, @user_agent, SYSUTCDATETIME()
          )
        `);

      // 6b. STATUS_CHANGE → IN_PROGRESS event.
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
            @token, @event_type, @status, @remarks, NULL, @ip, @user_agent, SYSUTCDATETIME()
          )
        `);

      // 6c. Bump submissions counter.
      await pool
        .request()
        .input('token', sql.VarChar(100), token)
        .query(`
          UPDATE fc_runner_tokens
          SET submissions = ISNULL(submissions, 0) + 1
          WHERE token = @token
        `);
    }

    // 7. Best-effort: flip the detailing job to IN_PROGRESS and record who
    // picked it up. pick_up_by feeds the Command Center "PICK UP BY" field —
    // only fill it when blank so later transitions never clobber an existing
    // assignment. Harmless no-op if the id belongs to a breakdown case instead.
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
        `);
    } catch (jobErr) {
      console.error('[mobile check-in] detailing job update failed:', jobErr);
    }

    // 8. Best-effort socket emit for live CCE "Runner Progress" updates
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
