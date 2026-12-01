import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { getDb } from '@/server/db';
import { isOpenRentalDetailingJob } from '@/lib/openRental';
import { nextJobRef, type JobRefPrefix } from '@/server/detailing/jobRef';
import { needsReplacementBeforeCcr, REPLACEMENT_REQUIRED_ERROR } from '@/lib/replacementGate';
import { canonicalExternalPublicHost } from '@/lib/sso-redirect';
import { stampCcrOnDetailingJob } from '@/server/detailing/stampCcrAssignment';
import { queueJobAssignedAlert } from '@/server/notifications/jobAssigned';
import type { Role } from '@/types/auth';

const ALLOWED_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'customer_service',
  'rental_officer',
  'traffic_controller',
  'cce',
];

const linkSchema = z.object({
  jobId: z.string().min(1).max(100),
  jobType: z.enum(['DETAILING', 'BREAKDOWN']).default('DETAILING'),
  runnerName: z.string().max(100).optional(),
  runnerPhone: z.string().max(32).optional(),
  // Web users.id of the picked CCR/SRT — used to scope the job to that person
  // in the mobile webapp (fc_mobile_dispatches). Optional: free-typed names
  // (not in the roster) skip mobile scoping and just get the WhatsApp link.
  runnerUserId: z.number().int().positive().optional(),
  /** Workshop visit number to pin this CCR onto (planner pair.seq). */
  pairSeq: z.number().int().min(1).max(99).optional(),
  // PIN is being phased out of the dispatch flow. When absent, the token is
  // minted with a NULL pin_hash and verified by token alone.
  pin: z
    .string()
    .regex(/^\d{4}$/u, 'PIN must be 4 digits')
    .optional(),
});

function generateToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

function resolveBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.PUBLIC_APP_URL;
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.replace(/\/+$/u, '');
  }
  return 'https://fleetopsuat.goldbell.com.sg:4010';
}

/**
 * WhatsApp handoff target for field CCR/SRT. Prefer the App Proxy / public
 * mobile host (`/m/login`) so staff off-VPN can open the link; fall back to
 * the LAN app URL when no public host is configured (dev/UAT).
 */
function resolveHandoffUrl(isOpenRental: boolean, jobId: string): string {
  const publicHost = canonicalExternalPublicHost();
  if (publicHost) {
    return `https://${publicHost}/m/login`;
  }
  const base = resolveBaseUrl();
  return isOpenRental
    ? `${base}/m/rentals?jobId=${encodeURIComponent(jobId)}`
    : `${base}/m`;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }
    if (!ALLOWED_ROLES.includes(user.role)) {
      return NextResponse.json(
        { success: false, error: 'Insufficient permissions' },
        { status: 403 },
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = linkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 400 },
      );
    }

    const { jobId, jobType, runnerName, runnerPhone, runnerUserId, pin: suppliedPin, pairSeq } = parsed.data;

    const pool = await getPool();

    // Validate job existence + pick the right prefix for the job ref.
    let prefix: JobRefPrefix;
    // What the token + mobile dispatch key on — the detailing job id, or the
    // resolved breakdown-case id when the caller passed the source job.
    let effectiveJobId = jobId;
    // A job that already carries an identity (e.g. a Recovery job minted CRSR
    // at creation) keeps it — minting here would give it a second number.
    let existingRef: string | null = null;
    let isOpenRental = false;
    if (jobType === 'DETAILING') {
      const jobResult = await pool
        .request()
        .input('id', sql.VarChar(100), jobId)
        .query<{
          id: string;
          job_type: string | null;
          job_scope: string | null;
          time_slot: string | null;
          replacement_decision: string | null;
          replacement_vehicle: string | null;
          detail_id: string | null;
        }>(
          `SELECT TOP 1 id, job_type, job_scope, time_slot, replacement_decision, replacement_vehicle, detail_id
           FROM fc_detailing_jobs WHERE id = @id`,
        );
      if (jobResult.recordset.length === 0) {
        return NextResponse.json(
          { success: false, error: 'Detailing job not found' },
          { status: 404 },
        );
      }
      const jobRow = jobResult.recordset[0];
      // Minting a link IS assigning the CCR/SRT — a job still waiting on its
      // replacement vehicle cannot hand off yet. BREAKDOWN-slot jobs are
      // exempt (matches the breakdown branch below): a later-added detailing
      // scope on a recovery job hands off while the replacement is decided
      // in parallel.
      if (
        jobRow.time_slot !== 'BREAKDOWN' &&
        needsReplacementBeforeCcr(jobRow.replacement_decision, jobRow.replacement_vehicle)
      ) {
        return NextResponse.json(
          { success: false, error: REPLACEMENT_REQUIRED_ERROR },
          { status: 409 },
        );
      }
      isOpenRental = isOpenRentalDetailingJob({
        purposeOfDetail: jobRow.job_type,
        jobScope: jobRow.job_scope,
        timeSlot: jobRow.time_slot,
      });
      prefix = isOpenRental ? 'CRRTL' : 'CRSVC';
      // detail_id is NVARCHAR(100) but job_ref below is VARCHAR(20) — an
      // over-long legacy value would bind truncated, so mint instead.
      const currentRef = (jobRow.detail_id ?? '').trim();
      if (currentRef && currentRef.length <= 20) existingRef = currentRef;
    } else {
      // BREAKDOWN — validate via Prisma. Callers may pass either the case id
      // or the Breakdown-lane detailing job it was replicated from (the
      // planner's assign flow only holds the job) — resolve to the OPEN case.
      const db = getDb();
      let brk = await db.breakdownCase.findUnique({
        where: { id: jobId },
        select: { id: true },
      });
      if (!brk) {
        brk = await db.breakdownCase.findFirst({
          where: { sourceDetailingJobId: jobId, status: 'OPEN' },
          select: { id: true },
        });
      }
      if (!brk) {
        return NextResponse.json(
          { success: false, error: 'Breakdown case not found' },
          { status: 404 },
        );
      }
      effectiveJobId = brk.id;
      // No replacement gate here — recovery/breakdown jobs hand off to the
      // SRT immediately; the replacement is decided in parallel (2026-08-18).
      prefix = 'CRBD';
    }

    const token = generateToken();
    // No PIN supplied → NULL pin_hash; verify endpoint accepts these tokens
    // without a PIN. Legacy rows with a pin_hash are unaffected.
    const pinHash = suppliedPin ? await bcrypt.hash(suppliedPin, 10) : null;

    const jobRef = existingRef ?? (await nextJobRef(prefix));

    // Re-send reuses the job's detail_id as job_ref. uq_runner_tokens_job_ref
    // is unique, so prior token rows still holding that ref must release it
    // (and be revoked) before we mint a new one.
    await pool
      .request()
      .input('job_id', sql.NVarChar(100), jobId)
      .input('job_ref', sql.VarChar(20), jobRef)
      .query(`
        UPDATE fc_runner_tokens
        SET revoked_at = COALESCE(revoked_at, GETDATE()),
            job_ref = NULL
        WHERE revoked_at IS NULL
          AND (
            job_id = @job_id
            OR job_ref = @job_ref
          )
      `);

    await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .input('job_id', sql.NVarChar(100), effectiveJobId)
      .input('job_type', sql.VarChar(20), jobType)
      .input('runner_name', sql.NVarChar(100), runnerName ?? null)
      .input('runner_phone', sql.VarChar(32), runnerPhone ?? null)
      .input('pin_hash', sql.VarChar(100), pinHash)
      .input('created_by', sql.Int, user.userId)
      .input('job_ref', sql.VarChar(20), jobRef)
      .query(`
        INSERT INTO fc_runner_tokens (
          token, job_id, job_type, runner_name, runner_phone, pin_hash,
          created_by, job_ref, created_at, expires_at, submissions
        )
        VALUES (
          @token, @job_id, @job_type, @runner_name, @runner_phone, @pin_hash,
          @created_by, @job_ref, GETDATE(), DATEADD(HOUR, 48, GETDATE()), 0
        )
      `);

    if (jobType === 'DETAILING') {
      await pool
        .request()
        .input('id', sql.VarChar(100), jobId)
        .input('detail_id', sql.VarChar(100), jobRef)
        .query(`
          UPDATE fc_detailing_jobs
          SET detail_id = @detail_id
          WHERE id = @id
            AND (detail_id IS NULL OR LTRIM(RTRIM(detail_id)) = '')
        `);
    }

    // Scope this job to the assigned CCR/SRT in the mobile webapp: mirror the
    // assignment into fc_mobile_dispatches so only they (and admins) see it.
    // Best-effort — never fail the link if the runner has no resolvable mobile
    // identity (e.g. free-typed name, or email missing).
    let runnerEmail: string | null = null;
    if (runnerUserId) {
      try {
        const db = getDb();
        const webUserRes = await pool
          .request()
          .input('uid', sql.Int, runnerUserId)
          .query<{ email: string | null; full_name: string | null }>(
            'SELECT email, full_name FROM users WHERE id = @uid',
          );
        const email = webUserRes.recordset[0]?.email?.trim().toLowerCase();
        const fullName = webUserRes.recordset[0]?.full_name?.trim() || null;
        if (email && email.includes('@')) {
          runnerEmail = email;
          const mobileUser = await db.mobileUser.upsert({
            where: { email },
            // Keep the mobile display name in step with the web full name when
            // known (never clobber with a null).
            update: fullName ? { fullName } : {},
            create: {
              email,
              fullName: fullName || email.split('@')[0],
              passwordHash: 'sso:azure-ad', // SSO sentinel — matches /api/mobile/auth/from-web
              role: 'FIELD_OFFICER',
              active: true,
            },
          });
          const caseType = jobType === 'BREAKDOWN' ? 'BREAKDOWN' : 'DETAILING';
          await db.mobileDispatch.upsert({
            where: { caseType_caseId_mobileUserId: { caseType, caseId: effectiveJobId, mobileUserId: mobileUser.id } },
            update: { status: 'DISPATCHED', cancelledAt: null },
            create: { caseType, caseId: effectiveJobId, mobileUserId: mobileUser.id, dispatchedBy: user.userId, status: 'DISPATCHED' },
          });
          queueJobAssignedAlert({ mobileUserId: mobileUser.id, caseType, caseId: effectiveJobId, pairSeq: jobType === 'DETAILING' ? pairSeq ?? null : null });
        }
      } catch (dispatchErr) {
        console.error('[runner link] mobile dispatch mirror failed:', dispatchErr);
      }
    }

    // Pin the CCR onto the workshop pair here. The planner also writes the
    // same JSON via PATCH, but that path is a field-edit and can 403 or lose
    // a race — this job then has a WhatsApp link and no chip.
    if (jobType === 'DETAILING' && pairSeq && runnerName?.trim()) {
      try {
        const stamped = await stampCcrOnDetailingJob({
          jobId,
          pairSeq,
          runnerName: runnerName.trim(),
          runnerEmail,
        });
        if (!stamped) console.error('[runner link] CCR stamp: no matching visit', { jobId, pairSeq });
      } catch (stampErr) {
        console.error('[runner link] CCR stamp failed:', stampErr);
      }
    }

    const url = resolveHandoffUrl(isOpenRental, jobId);

    return NextResponse.json({
      success: true,
      data: { token, url, jobRef },
    });
  } catch (err) {
    console.error('[runner link] failed:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to create link' },
      { status: 500 },
    );
  }
}
