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

const bodySchema = z.object({
  // Photos captured at the customer's place for THIS delivery — attached to
  // the pair being delivered. /uploads/ paths only (stored-XSS guard).
  photoUrls: z
    .array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path'))
    .max(20)
    .optional(),
});

/**
 * POST /api/mobile/assignments/[id]/delivered
 *
 * The CCR arrived at the customer's place and hands the vehicle over —
 * stamps deliveredAt/deliveredBy on their current outstanding pair and logs
 * a MOBILE_DELIVERED progress event for the CCE timeline. Idempotent — a
 * re-tap after delivery changes nothing.
 *
 * Open Rental legs get two extra rules: photos are MANDATORY (the pair must
 * carry at least one, just-uploaded or previously saved) and the delivery
 * also completes the visit — handing the rental over IS the job. Other
 * scopes just record the milestone; Completed Job stays a separate press.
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
      .query<{ workshop_scopes: string | null }>(
        `SELECT workshop_scopes FROM fc_detailing_jobs WHERE id = @id`,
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

    // Open Rental: photos are mandatory — just uploaded or already on the pair.
    // The combined leg is checked first: its text also matches the single-leg
    // detectors (see isOpenCloseRentalScopePair).
    const openClose = isOpenCloseRentalScopePair(target);
    const openRental = openClose || isOpenRentalScopePair(target);
    const combinedPhotos = [...new Set([...(target.photos ?? []), ...photoUrls])].slice(0, 30);
    if (openRental && combinedPhotos.length === 0) {
      return NextResponse.json(
        { success: false, error: 'At least one photo is required before marking the vehicle delivered' },
        { status: 400 },
      );
    }

    const nowIso = new Date().toISOString();
    const deliveredBy = mobileUser.fullName || mobileUser.email;
    const photosAt = { ...(target.photosAt ?? {}) };
    for (const u of photoUrls) if (!photosAt[u]) photosAt[u] = nowIso;

    const next = pairs.map((p) =>
      p === target
        ? {
            ...p,
            // Open Rental: the delivery IS the visit — completes the pair.
            ...(openRental ? { completed: true, completedAt: nowIso } : {}),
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
      data: { delivered: true, visitCompleted: openRental, visitCollected: openClose },
    });
  } catch (error) {
    console.error('[mobile delivered] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to mark the vehicle delivered' },
      { status: 500 },
    );
  }
}
