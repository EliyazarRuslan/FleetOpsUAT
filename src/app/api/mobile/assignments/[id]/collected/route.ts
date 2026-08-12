import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { pushRunnerUpdate } from '@/server/events';
import {
  normalizeWorkshopScopes,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { isCloseRentalScopePair, isOpenCloseRentalScopePair } from '@/lib/openRental';

/**
 * POST /api/mobile/assignments/[id]/collected
 *
 * The CCR taps Collected — they have physically collected the vehicle for
 * their CURRENT visit. Stamps collectedAt/collectedBy on the first
 * outstanding un-collected pair assigned to the caller and logs a
 * MOBILE_COLLECTED runner event so the CCE sees it in CCR/SRT Progress.
 * Idempotent — a visit already collected returns success without changes.
 *
 * Close Rental legs: receiving the vehicle back IS the job, so Collected
 * also completes the visit (the pair turns green on the web planner).
 */

/** Match a pair to the caller — email is the stable key; name is the legacy
 *  fallback (mirrors mapDetailingRow in ../route.ts). */
function pairIsMine(p: WorkshopScopePair, name: string, email: string): boolean {
  const pe = (p.ccrEmail ?? '').trim().toLowerCase();
  return pe
    ? email !== '' && pe === email
    : name !== '' && (p.ccr ?? '').trim().toLowerCase() === name;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 },
      );
    }

    const { id } = await params;

    const readPool = await getReadPool();
    const userResult = await readPool
      .request()
      .input('email', sql.VarChar(256), mobileUser.email.toLowerCase())
      .query<{ full_name: string | null }>(
        `SELECT TOP 1 full_name FROM users WHERE LOWER(email) = @email`,
      );
    const collectedBy =
      userResult.recordset[0]?.full_name || mobileUser.fullName || mobileUser.email;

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

    // Stamp the caller's current visit — first outstanding un-collected pair.
    // Same accepted read-modify-write race as the other per-visit stamps.
    const meName = (mobileUser.fullName ?? '').trim().toLowerCase();
    const meEmail = (mobileUser.email ?? '').trim().toLowerCase();
    const pairs = normalizeWorkshopScopes(job.workshop_scopes);
    const now = new Date();
    const target = pairs.find(
      (p) =>
        pairIsMine(p, meName, meEmail) &&
        p.completed !== true &&
        p.unsuccessful !== true &&
        !p.collectedAt,
    );
    let collectedScope: string | null = null;
    // A combined Open-Close leg matches isCloseRentalScopePair too, but there
    // the DELIVERY completes the visit (and carries the mandatory photo gate) —
    // a collection alone must not close it.
    const closeRental = target
      ? isCloseRentalScopePair(target) && !isOpenCloseRentalScopePair(target)
      : false;
    if (target) {
      target.collectedAt = now.toISOString();
      target.collectedBy = collectedBy;
      if (closeRental) {
        // Close Rental: the collection IS the visit — completes the pair.
        target.completed = true;
        target.completedAt = now.toISOString();
      }
      collectedScope = target.scope || target.workshop || null;
      await pool
        .request()
        .input('id', sql.NVarChar(100), id)
        .input('scopes', sql.NVarChar(sql.MAX), JSON.stringify(pairs))
        .query(
          `UPDATE fc_detailing_jobs SET workshop_scopes = @scopes, updated_at = GETDATE() WHERE id = @id`,
        );
    }

    // CCE progress timeline event (best-effort) — MOBILE_COLLECTED on the
    // job's latest live runner token. Undispatched pool jobs have no token.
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
      if (token && target) {
        await pool
          .request()
          .input('token', sql.VarChar(100), token)
          .input('event_type', sql.VarChar(20), 'MOBILE_COLLECTED')
          .input(
            'remarks',
            sql.NVarChar(1000),
            collectedScope
              ? `Vehicle collected: ${collectedScope} — ${collectedBy}`
              : `Vehicle collected by ${collectedBy}`,
          )
          .query(`
            INSERT INTO fc_runner_token_events (
              token, event_type, status, remarks, photo_url, ip, user_agent, created_at
            )
            VALUES (
              @token, @event_type, NULL, @remarks, NULL, NULL, NULL, GETDATE()
            )
          `);
        pushRunnerUpdate({
          jobId: id,
          token,
          status: 'PICKED_UP',
          createdAt: now.toISOString(),
        });
      }
    } catch (eventErr) {
      console.error('[mobile collected] progress event failed:', eventErr);
    }

    return NextResponse.json({
      success: true,
      data: { collectedBy, visitCollected: true, visitCompleted: closeRental },
    });
  } catch (error) {
    console.error('[mobile collected] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to mark the vehicle collected' },
      { status: 500 },
    );
  }
}
