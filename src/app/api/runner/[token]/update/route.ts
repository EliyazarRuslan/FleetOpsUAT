import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getPool, sql } from '@/lib/db';
import { pushRunnerUpdate } from '@/server/events';

type TokenRow = {
  token: string;
  job_id: string;
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
};

const RUNNER_STATUSES = [
  'TO_START',
  'EN_ROUTE',
  'PICKED_UP',
  'DELIVERED',
  'ISSUE',
] as const;

const updateSchema = z.object({
  status: z.enum(RUNNER_STATUSES),
  remarks: z.string().max(1000).optional(),
  photoUrl: z.string().max(5_000_000).optional(),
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

    const cookieName = `rt_${token}`;
    const cookieValue = request.cookies.get(cookieName)?.value;
    if (!cookieValue || cookieValue !== token) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized — verify PIN first' },
        { status: 401 },
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 400 },
      );
    }

    const { status, remarks, photoUrl } = parsed.data;

    const pool = await getPool();

    const tokenResult = await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .query<TokenRow>(`
        SELECT token, job_id, expires_at, revoked_at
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

    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      null;
    const ua = request.headers.get('user-agent') || null;

    // 1. Insert STATUS_CHANGE event
    await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .input('event_type', sql.VarChar(20), 'STATUS_CHANGE')
      .input('status', sql.VarChar(20), status)
      .input('remarks', sql.NVarChar(1000), remarks ?? null)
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

    // 2. Insert PHOTO event when a photo is provided
    if (photoUrl) {
      await pool
        .request()
        .input('token', sql.VarChar(100), token)
        .input('event_type', sql.VarChar(20), 'PHOTO')
        .input('status', sql.VarChar(20), status)
        .input('photo_url', sql.NVarChar(sql.MAX), photoUrl)
        .input('ip', sql.VarChar(64), ip)
        .input('user_agent', sql.NVarChar(500), ua)
        .query(`
          INSERT INTO fc_runner_token_events (
            token, event_type, status, remarks, photo_url, ip, user_agent, created_at
          )
          VALUES (
            @token, @event_type, @status, NULL, @photo_url, @ip, @user_agent, SYSUTCDATETIME()
          )
        `);
    }

    // 3. Update fc_detailing_jobs
    const setClauses: string[] = ['runner_status = @status'];
    const jobReq = pool
      .request()
      .input('id', sql.VarChar(100), tokenRow.job_id)
      .input('status', sql.VarChar(20), status);

    if (remarks !== undefined) {
      jobReq.input('remarks', sql.NVarChar(1000), remarks);
      setClauses.push('runner_remarks = @remarks');
    }
    if (status === 'PICKED_UP') {
      // Only set runner_arrival_at once
      setClauses.push(
        'runner_arrival_at = COALESCE(runner_arrival_at, SYSUTCDATETIME())',
      );
    }
    if (status === 'DELIVERED') {
      setClauses.push("task_status = 'DONE'");
    }
    setClauses.push('updated_at = GETDATE()');

    await jobReq.query(
      `UPDATE fc_detailing_jobs SET ${setClauses.join(', ')} WHERE id = @id`,
    );

    // 4. Bump submissions counter
    await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .query(`
        UPDATE fc_runner_tokens
        SET submissions = ISNULL(submissions, 0) + 1
        WHERE token = @token
      `);

    const createdAt = new Date().toISOString();

    // 5. Emit socket event — best-effort
    try {
      pushRunnerUpdate({
        jobId: tokenRow.job_id,
        token,
        status,
        createdAt,
      });
    } catch (emitErr) {
      console.error('[runner update] event emit failed:', emitErr);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to record update',
      },
      { status: 500 },
    );
  }
}
