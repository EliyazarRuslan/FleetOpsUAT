import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getPool, sql } from '@/lib/db';
import { tripAllowanceTotal } from '@/lib/claims/tripAllowance';
import { laneRankMoveSet } from '@/server/detailing/laneOrder';
import { getUserFromRequest } from '@/lib/auth';
import { verifyRunnerAttachment } from '@/server/runnerAttachments';
import { pushRunnerUpdate } from '@/server/events';
import { enforceRunnerTier } from '@/server/claims/runnerClaimTier';
import { isReportVisitFollower, recordSameTripZeroPay } from '@/server/sameTrip/follower';

type TokenRow = {
  token: string;
  job_id: string;
  runner_name: string | null;
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
};

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/u;

const photoSchema = z.object({ attachmentRef: z.string().min(1).max(4096) });

const claimSchema = z.object({
  startTime: z.string().regex(timeRe, 'HH:MM').optional(),
  endTime: z.string().regex(timeRe, 'HH:MM').optional(),
  numDetails: z.number().int().min(0).max(10).optional(),
  majorClaimTier: z.enum(['TIER_1', 'TIER_2', 'TIER_3']).nullish(),
  obuNumber: z.string().max(50).optional(),
  mileage: z.number().int().nonnegative().optional(),
  vehExpenseDeclared: z.boolean(),
  vehExpenseAmount: z.number().nonnegative().optional(),
  vehExpenseRemarks: z.string().max(1000).optional(),
  rplExpenseDeclared: z.boolean(),
  rplExpenseAmount: z.number().nonnegative().optional(),
  rplExpenseRemarks: z.string().max(1000).optional(),
  rplVehLocationFinal: z.enum(['GOING_OUT', 'SPOTTISWOODE', 'RAEBURN']).optional(),
  rplCleanliness: z.enum(['NORMAL', 'EXCESSIVE']).optional(),
  photos: z.array(photoSchema).max(8),
});

function isExpired(expiresAt: Date | string | null): boolean {
  if (!expiresAt) return false;
  const exp = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  return exp.getTime() <= Date.now();
}

const tierMap: Record<string, string> = {
  TIER_1: 'major_tier_1',
  TIER_2: 'major_tier_2',
  TIER_3: 'major_tier_3',
};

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

    // CCR email auto-pull from FleetOps JWT (optional — if runner signed in)
    const fleetUser = await getUserFromRequest(request);
    const ccrEmail = fleetUser?.email ?? null;

    const body = await request.json().catch(() => null);
    const parsed = claimSchema.safeParse(body);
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
        SELECT token, job_id, runner_name, expires_at, revoked_at
        FROM fc_runner_tokens
        WHERE token = @token
      `);
    const tokenRow = tokenResult.recordset[0];
    if (!tokenRow) return NextResponse.json({ success: false, error: 'Token not found' }, { status: 404 });
    if (tokenRow.revoked_at) return NextResponse.json({ success: false, error: 'Token revoked' }, { status: 403 });
    if (isExpired(tokenRow.expires_at)) return NextResponse.json({ success: false, error: 'Token expired' }, { status: 403 });

    let photos;
    try { photos = await Promise.all(c.photos.map((p) => verifyRunnerAttachment(p.attachmentRef, tokenRow.job_id, token))); }
    catch { return NextResponse.json({ success: false, error: 'Invalid attachment reference; upload the photo again' }, { status: 400 }); }

    // Enforce submit-once via unique index. Check first for friendly error.
    const dup = await pool
      .request()
      .input('job_id', sql.NVarChar(100), tokenRow.job_id)
      .query(`SELECT TOP 1 id FROM fc_runner_submissions WHERE job_id = @job_id`);
    if (dup.recordset[0]) {
      return NextResponse.json(
        { success: false, error: 'Claim already submitted for this job' },
        { status: 409 },
      );
    }

    // Load rates — server recomputes totals
    const ratesResult = await pool.request().query<{ key_name: string; amount_sgd: number }>(`
      SELECT key_name, amount_sgd FROM fc_runner_rates WHERE active = 1
    `);
    const rates: Record<string, number> = {};
    for (const r of ratesResult.recordset) rates[r.key_name] = Number(r.amount_sgd);

    // Same major-claim eligibility as the mobile report: keep, lower or drop.
    const enforcedTier = await enforceRunnerTier(pool, {
      jobId: tokenRow.job_id,
      requested: c.majorClaimTier ?? null,
      ccrEmail,
      runnerName: tokenRow.runner_name,
    });

    // Same Trip: a later job of a trip already paid that day pays $0 — the
    // claim still files (never rejected) at 0 details, no tier. Judged like a
    // filed report: the claimant's own pair (its seq and paid day) when the
    // visit was recorded, else as a visit completing today.
    const claimant = { email: ccrEmail?.trim() ?? '', name: tokenRow.runner_name?.trim() || null };
    const follower = claimant.email || claimant.name
      ? await isReportVisitFollower(pool, {
          jobId: tokenRow.job_id, who: claimant, visitSeq: null,
        }).catch((err) => {
          console.error('[submit-claim] same trip check failed:', err);
          return false;
        })
      : false;
    if (follower) {
      recordSameTripZeroPay({
        jobId: tokenRow.job_id, actorEmail: ccrEmail, actorName: claimant.name || ccrEmail,
      });
    }
    const majorClaimTier = follower ? null : enforcedTier;
    const numDetails = follower ? 0 : c.numDetails ?? null;

    const perDetailRate = rates['per_detail'] ?? 0;
    const majorAmount =
      majorClaimTier ? rates[tierMap[majorClaimTier]] ?? 0 : 0;
    // A tier pays flat and replaces the per-detail base.
    const tripAllowance = follower ? 0 : tripAllowanceTotal(c.numDetails ?? 0, majorAmount, perDetailRate);

    // Insert submission
    const insertReq = pool.request();
    insertReq.input('token', sql.VarChar(100), token);
    insertReq.input('job_id', sql.NVarChar(100), tokenRow.job_id);
    insertReq.input('start_time', sql.VarChar(5), c.startTime ?? null);
    insertReq.input('end_time', sql.VarChar(5), c.endTime ?? null);
    insertReq.input('num_details', sql.Int, numDetails);
    insertReq.input('major_tier', sql.VarChar(20), majorClaimTier);
    insertReq.input('major_amount', sql.Decimal(10, 2), majorClaimTier ? majorAmount : null);
    insertReq.input('trip_total', sql.Decimal(10, 2), tripAllowance);
    insertReq.input('obu', sql.VarChar(50), c.obuNumber ?? null);
    insertReq.input('mileage', sql.Int, c.mileage ?? null);
    insertReq.input('veh_decl', sql.Bit, c.vehExpenseDeclared);
    insertReq.input('veh_amt', sql.Decimal(10, 2), c.vehExpenseDeclared ? (c.vehExpenseAmount ?? null) : null);
    insertReq.input('veh_rem', sql.NVarChar(1000), c.vehExpenseDeclared ? (c.vehExpenseRemarks ?? null) : null);
    insertReq.input('rpl_decl', sql.Bit, c.rplExpenseDeclared);
    insertReq.input('rpl_amt', sql.Decimal(10, 2), c.rplExpenseDeclared ? (c.rplExpenseAmount ?? null) : null);
    insertReq.input('rpl_rem', sql.NVarChar(1000), c.rplExpenseDeclared ? (c.rplExpenseRemarks ?? null) : null);
    insertReq.input('rpl_loc', sql.VarChar(30), c.rplVehLocationFinal ?? null);
    insertReq.input('rpl_clean', sql.VarChar(20), c.rplCleanliness ?? null);
    insertReq.input('ccr_email', sql.VarChar(255), ccrEmail);

    const subResult = await insertReq.query<{ id: number }>(`
      INSERT INTO fc_runner_submissions (
        token, job_id, start_time, end_time, num_details,
        major_claim_tier, major_claim_amount, trip_allowance_total,
        obu_number, mileage,
        veh_expense_declared, veh_expense_amount, veh_expense_remarks,
        rpl_expense_declared, rpl_expense_amount, rpl_expense_remarks,
        rpl_veh_location_final, rpl_cleanliness, ccr_email
      )
      OUTPUT INSERTED.id
      VALUES (
        @token, @job_id, @start_time, @end_time, @num_details,
        @major_tier, @major_amount, @trip_total,
        @obu, @mileage,
        @veh_decl, @veh_amt, @veh_rem,
        @rpl_decl, @rpl_amt, @rpl_rem,
        @rpl_loc, @rpl_clean, @ccr_email
      )
    `);
    const submissionId = subResult.recordset[0]?.id;
    if (!submissionId) {
      return NextResponse.json(
        { success: false, error: 'Submission insert returned no id' },
        { status: 500 },
      );
    }

    // Link photos — pool requests are independent (no transaction here),
    // so parallel INSERTs are safe and faster.
    await Promise.all(
      photos.map((p) =>
        pool
          .request()
          .input('sub', sql.Int, submissionId)
          .input('kind', sql.VarChar(30), p.kind)
          .input('storage_type', sql.VarChar(20), p.storageType)
          .input('storage_path', sql.NVarChar(1000), p.storagePath)
          .input('mime', sql.VarChar(50), p.mimeType ?? null)
          .input('size', sql.Int, p.sizeBytes ?? null)
          .query(`
            INSERT INTO fc_runner_submission_photos (
              submission_id, kind, storage_type, storage_path, mime_type, size_bytes
            )
            VALUES (@sub, @kind, @storage_type, @storage_path, @mime, @size)
          `),
      ),
    );

    // Mark job DONE + overall status COMPLETED (leaving its lane's run order
    // unless it was already in Ready to return).
    const rankSet = await laneRankMoveSet({ status: "'COMPLETED'" });
    await pool
      .request()
      .input('id', sql.NVarChar(100), tokenRow.job_id)
      .query(`
        UPDATE fc_detailing_jobs
        SET task_status = 'DONE',
            runner_status = 'DELIVERED',
            status = 'COMPLETED'${rankSet},
            updated_at = GETDATE()
        WHERE id = @id
      `);

    // SUBMITTED event
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      null;
    const ua = request.headers.get('user-agent') || null;
    await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .input('event_type', sql.VarChar(20), 'SUBMITTED')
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

    try {
      pushRunnerUpdate({
        jobId: tokenRow.job_id,
        token,
        status: 'DELIVERED',
        createdAt: new Date().toISOString(),
      });
    } catch (emitErr) {
      console.error('[submit-claim] socket emit failed:', emitErr);
    }

    return NextResponse.json({
      success: true,
      data: {
        submissionId,
        tripAllowanceTotal: tripAllowance,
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
