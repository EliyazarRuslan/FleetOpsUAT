import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import { db } from '@/server/db';
import {
  normalizeWorkshopScopes,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { isOpenCloseRentalScopePair, isOpenRentalScopePair } from '@/lib/openRental';
import { autoTagAfterSave } from '@/server/claims/earlyJobTagging';
import { recordFailedVisit } from '@/server/claims/failedVisitClaim';

const bodySchema = z.object({
  /** Why the delivery failed — goes into the pair's permanent failures log. */
  reason: z.string().max(400).optional(),
});

/**
 * POST /api/mobile/assignments/[id]/failed
 *
 * Rental handover legs only (Open Rental, or the combined Open-Close leg): the
 * CCR could not hand the vehicle over (customer no-show, rejection at the door,
 * …) — the visit is marked FAILED with the same semantics as the planner's
 * FAILED tick (WorkshopScopeEditor):
 *
 *   - `unsuccessful: true` on the pair (current-state flag),
 *   - a permanent `{ccr, at, reason?}` entry appended to the pair's
 *     append-only `failures` log,
 *   - the live CCR assignment freed (ccr/ccrEmail dropped) so the CCE can
 *     re-assign the visit,
 *   - the caller's open dispatch row cancelled so the job leaves their queue.
 *
 * Idempotent — a re-tap on an already-failed visit changes nothing.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;

    const body = await request.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid body' },
        { status: 400 },
      );
    }
    const reason = parsed.data.reason?.trim() ?? '';

    const pool = await getPool();
    const jobResult = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query<{ workshop_scopes: string | null }>(
        `SELECT workshop_scopes FROM fc_detailing_jobs WHERE id = @id`,
      );

    const job = jobResult.recordset[0];
    if (!job) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    const pairs = normalizeWorkshopScopes(job.workshop_scopes);
    // Match on email (stable identity); fall back to name only for legacy pairs
    // that carry no ccrEmail — same rule as delivered / scope-completed.
    const meName = mobileUser.fullName.trim().toLowerCase();
    const meEmail = mobileUser.email.trim().toLowerCase();
    const isMine = (p: WorkshopScopePair): boolean => {
      const pe = (p.ccrEmail ?? '').trim().toLowerCase();
      if (pe) return meEmail !== '' && pe === meEmail;
      return meName !== '' && (p.ccr ?? '').trim().toLowerCase() === meName;
    };

    // The current visit: the caller's first outstanding pair.
    const target = pairs.find(
      (p) => isMine(p) && p.completed !== true && p.unsuccessful !== true,
    );
    if (!target) {
      // A pair of theirs already failed → idempotent success.
      const alreadyFailed = pairs.some((p) => isMine(p) && p.unsuccessful === true);
      if (alreadyFailed) {
        return NextResponse.json({ success: true, data: { failed: true } });
      }
      return NextResponse.json(
        { success: false, error: 'No workshop scope is assigned to you on this job' },
        { status: 400 },
      );
    }

    // FAILED JOB is the rental-handover escape hatch only (Open Rental and the
    // combined Open-Close leg) — other scopes go through the CCE (planner
    // FAILED tick), not a mobile self-serve action.
    if (!isOpenRentalScopePair(target) && !isOpenCloseRentalScopePair(target)) {
      return NextResponse.json(
        { success: false, error: 'Failed Job is only available on Open Rental legs' },
        { status: 400 },
      );
    }

    const nowIso = new Date().toISOString();
    const failedBy = mobileUser.fullName || mobileUser.email;

    // Mirror the planner's FAILED tick: flag + permanent failure entry, live
    // assignment freed (ccr/ccrEmail dropped), visit stamps preserved.
    const next = pairs.map((p) => {
      if (p !== target) return p;
      const { ccr, ccrEmail, ...rest } = p;
      void ccr;
      void ccrEmail;
      return {
        ...rest,
        unsuccessful: true as const,
        failures: [
          ...(p.failures ?? []),
          {
            ccr: failedBy,
            ccrEmail: mobileUser.email.trim().toLowerCase(),
            at: nowIso,
            ...(p.startedAt ? { startedAt: p.startedAt } : {}),
            ...(reason ? { reason } : {}),
          },
        ],
      };
    });

    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('ws', sql.NVarChar, JSON.stringify(next))
      .query(
        `UPDATE fc_detailing_jobs SET workshop_scopes = @ws, updated_at = GETDATE() WHERE id = @id`,
      );

    // Every real pair now unsuccessful → the whole job is FAILED (same
    // auto-flip the planner's FAILED tick performs in the detailing PATCH).
    // Terminal statuses are never overridden.
    const contentPairs = next.filter(
      (p) => (p.workshop ?? '').trim() || (p.scope ?? '').trim(),
    );
    const allFailed =
      contentPairs.length > 0 && contentPairs.every((p) => p.unsuccessful === true);
    if (allFailed) {
      await pool
        .request()
        .input('id', sql.NVarChar(100), id)
        .query(`
          UPDATE fc_detailing_jobs
          SET status = 'FAILED', updated_at = GETDATE()
          WHERE id = @id AND (status IS NULL OR status NOT IN ('COMPLETED', 'CANCELLED'))
        `);
      // A failed job earns no Early Job $25 (R6) — auto-untag (best-effort).
      await autoTagAfterSave(id, { userId: null, email: mobileUser.email, name: failedBy });
    }

    // Failed-visit pay: the $2 (paid unless the CCE deducts it) plus the $12
    // when the visit qualifies (spec 2026-09-29). Best-effort — never fails
    // the failure itself.
    try {
      await recordFailedVisit({
        jobId: id,
        seq: target.seq ?? null,
        ccrEmail: mobileUser.email,
        ccrName: failedBy,
        startedAt: target.startedAt ?? null,
        failedAt: nowIso,
        failedBy: `${failedBy} (CCR)`,
        reason: reason || null,
      });
    } catch (payErr) {
      console.error('[mobile failed] failed-visit pay failed:', payErr);
    }

    // The failed visit is no longer the caller's — close their open dispatch
    // so the job leaves their Active queue. Best-effort.
    try {
      await db.mobileDispatch.updateMany({
        where: {
          caseType: 'DETAILING',
          caseId: id,
          mobileUserId: mobileUser.id,
          status: { in: ['DISPATCHED', 'ACK'] },
        },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
    } catch (dispatchErr) {
      console.error('[mobile failed] dispatch close failed:', dispatchErr);
    }

    // CCE progress timeline event (best-effort) — MOBILE_FAILED on the job's
    // latest live runner token. Undispatched jobs have no token; skip.
    try {
      const tokenResult = await pool
        .request()
        .input('id', sql.VarChar(100), id)
        .query<{ token: string }>(`
          SELECT TOP 1 token
          FROM fc_runner_tokens
          WHERE job_id = @id AND revoked_at IS NULL
          ORDER BY created_at DESC
        `);
      const token = tokenResult.recordset[0]?.token ?? null;
      if (token) {
        await pool
          .request()
          .input('token', sql.VarChar(100), token)
          .input('event_type', sql.VarChar(20), 'MOBILE_FAILED')
          .input(
            'remarks',
            sql.NVarChar(1000),
            `Job failed — ${failedBy}${reason ? `: ${reason}` : ''}`,
          )
          .query(`
            INSERT INTO fc_runner_token_events (
              token, event_type, status, remarks, photo_url, ip, user_agent, created_at
            )
            VALUES (
              @token, @event_type, NULL, @remarks, NULL, NULL, NULL, GETDATE()
            )
          `);
      }
    } catch (eventErr) {
      console.error('[mobile failed] progress event failed:', eventErr);
    }

    return NextResponse.json({ success: true, data: { failed: true } });
  } catch (error) {
    console.error('[mobile failed] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to mark the job as failed' },
      { status: 500 },
    );
  }
}
