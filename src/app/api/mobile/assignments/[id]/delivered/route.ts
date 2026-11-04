import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import { mergeDetailingJobPhotoUrls } from '@/server/detailingPhotos';
import {
  normalizeWorkshopScopes,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { isOpenCloseRentalScopePair, isOpenRentalScopePair } from '@/lib/openRental';
import { consumePreOpen } from '@/server/preopen/consume';
import type { PreopenActor } from '@/server/preopen/events';
import type { HandoverAssignee } from '@/server/preopen/handoverJob';
import {
  PREOPEN_CLEAR,
  guardMobilePreOpen,
  preOpenResponseExtra,
  recordPreOpenWarning,
  type PreOpenGuard,
} from '@/server/preopen/guard';

const bodySchema = z.object({
  // Photos captured at the customer's place for THIS delivery — attached to
  // the pair being delivered. /uploads/ paths only (stored-XSS guard).
  photoUrls: z
    .array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path'))
    .max(20)
    .optional(),
});

const PREOPEN_WHERE = 'Mobile Delivered';

/**
 * Pre-open guard for this visit (plan Task 4.7). Only an Open Rental or
 * Open-Close leg hands a car over — the job's own vehicle (`vehicle_number`,
 * the Open Rental plate on an Open-Close trip). Open-Close is tested first
 * (its text also matches the single-leg checks); a pure Close Rental leg or
 * any other scope is CLEAR with no read. The job id keys the handover, so a
 * check already consumed by `job:<id>` (e.g. the same job's mobile check-out)
 * reads SAME_HANDOVER.
 */
async function guardDelivery(
  pair: WorkshopScopePair, plate: string | null, jobId: string, assignee: HandoverAssignee,
): Promise<PreOpenGuard> {
  const rentalLeg = isOpenCloseRentalScopePair(pair) || isOpenRentalScopePair(pair);
  if (!rentalLeg) return PREOPEN_CLEAR;
  return guardMobilePreOpen(plate, { jobId, assignee });
}

/**
 * Pre-open after the delivery is stamped: a warned handover writes a WARN
 * event; a clear one consumes the QC pass on `job:<id>`. CLEAR (flag off,
 * schema absent, not a rental leg) and SAME_HANDOVER do nothing. A concurrent
 * double-tap consumes on the same ref, so the second is a no-op. Never throws.
 */
async function afterPreOpenDelivery(
  guard: PreOpenGuard, actor: PreopenActor, plate: string | null, jobId: string,
): Promise<void> {
  if (!guard.ok || !guard.state || guard.state.kind === 'SAME_HANDOVER') return;
  const ref = guard.handoverRef ?? `job:${jobId}`;
  if (guard.mode === 'warn') {
    await recordPreOpenWarning(guard, actor, { where: PREOPEN_WHERE, ref });
    return;
  }
  await consumePreOpen({ plate, kind: 'DELIVERED', ref, actor, guardKind: guard.state.kind });
}

/**
 * POST /api/mobile/assignments/[id]/delivered
 *
 * The CCR arrived at the customer's place and hands the vehicle over —
 * stamps deliveredAt/deliveredBy on their current outstanding pair and logs
 * a MOBILE_DELIVERED progress event for the CCE timeline. Idempotent — a
 * re-tap after delivery changes nothing.
 *
 * Open Rental legs get one extra rule: photos are MANDATORY (the pair must
 * carry at least one, just-uploaded or previously saved). Completion is NOT
 * stamped here for any scope — the CCR's separate Submit Job press
 * (scope-completed) closes the visit and turns the planner scope green.
 *
 * Open-Close Rental legs are one trip carrying both rental vehicles: the same
 * press stamps the collection too, so the CCR has a single action to take.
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
    const photoUrls = parsed.data.photoUrls ?? [];

    const pool = await getPool();
    const jobResult = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query<{ workshop_scopes: string | null; vehicle_number: string | null }>(
        `SELECT workshop_scopes, vehicle_number FROM fc_detailing_jobs WHERE id = @id`,
      );

    const job = jobResult.recordset[0];
    if (!job) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    const pairs = normalizeWorkshopScopes(job.workshop_scopes);
    // Match on email (stable identity); fall back to name only for legacy pairs
    // that carry no ccrEmail — same rule as scope-completed.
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
      // Distinguish "not yours" from "already delivered / completed".
      const alreadyDone = pairs.some(
        (p) => isMine(p) && (p.completed === true || p.deliveredAt),
      );
      if (alreadyDone) {
        return NextResponse.json({ success: true, data: { delivered: true } });
      }
      return NextResponse.json(
        { success: false, error: 'No workshop scope is assigned to you on this job' },
        { status: 400 },
      );
    }
    if (target.deliveredAt) {
      return NextResponse.json({ success: true, data: { delivered: true } });
    }

    // Pre-open guard (flag-gated) after both early returns, before any write.
    // No override on the phone: a block says "ask the office".
    const preOpenGuard = await guardDelivery(target, job.vehicle_number, id, {
      fullName: mobileUser.fullName, email: mobileUser.email,
    });
    if (!preOpenGuard.ok) return preOpenGuard.response;

    // Photos attach when present — optional on every leg. The combined
    // Open-Close leg is detected so the same press stamps the collection too.
    const openClose = isOpenCloseRentalScopePair(target);
    const combinedPhotos = [...new Set([...(target.photos ?? []), ...photoUrls])].slice(0, 30);

    const nowIso = new Date().toISOString();
    const deliveredBy = mobileUser.fullName || mobileUser.email;
    const photosAt = { ...(target.photosAt ?? {}) };
    for (const u of photoUrls) if (!photosAt[u]) photosAt[u] = nowIso;

    const next = pairs.map((p) =>
      p === target
        ? {
            ...p,
            // Rental legs record the milestone only — completion is the CCR's
            // separate Submit Job press (scope-completed), which is what turns
            // the planner scope green.
            deliveredAt: nowIso,
            deliveredBy,
            // Open-Close Rental: the trip collects the close-rental vehicle
            // back in the same visit — one press, both milestones.
            ...(openClose ? { collectedAt: nowIso, collectedBy: deliveredBy } : {}),
            ...(combinedPhotos.length ? { photos: combinedPhotos } : {}),
            ...(Object.keys(photosAt).length ? { photosAt } : {}),
          }
        : p,
    );

    // Only the pairs JSON changes — the delivery leg never flips the job to
    // WORKSHOP (the vehicle is with the customer, not at a workshop).
    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('ws', sql.NVarChar, JSON.stringify(next))
      .query(
        `UPDATE fc_detailing_jobs SET workshop_scopes = @ws, updated_at = GETDATE() WHERE id = @id`,
      );

    await afterPreOpenDelivery(preOpenGuard, { mobileUserId: mobileUser.id }, job.vehicle_number, id);

    // Mirror the delivery photos into job-level photo_urls (planner grid).
    if (photoUrls.length > 0) {
      await mergeDetailingJobPhotoUrls(id, photoUrls);
    }

    // CCE progress timeline event (best-effort) — MOBILE_DELIVERED on the
    // job's latest live runner token. Undispatched jobs have no token; skip.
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
          .input('event_type', sql.VarChar(20), 'MOBILE_DELIVERED')
          .input(
            'remarks',
            sql.NVarChar(1000),
            openClose
              ? `Delivered + collected — ${deliveredBy}`
              : `Delivered to customer — ${deliveredBy}`,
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
      console.error('[mobile delivered] progress event failed:', eventErr);
    }

    return NextResponse.json({
      success: true,
      // preOpenWarning sits inside data: mobileApi.post returns json.data only.
      data: {
        delivered: true,
        visitCompleted: false,
        visitCollected: openClose,
        ...preOpenResponseExtra(preOpenGuard),
      },
    });
  } catch (error) {
    console.error('[mobile delivered] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to mark the vehicle delivered' },
      { status: 500 },
    );
  }
}
