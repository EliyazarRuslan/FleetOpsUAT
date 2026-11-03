import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { pushRunnerUpdate } from '@/server/events';
import { autoClaimScopeVisit, stampMajorJobClaim } from '@/server/detailing/autoClaim';
import {
  normalizeWorkshopScopes,
  withPairSeqs,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';

const bodySchema = z.object({
  // The CCR brought back only the customer's vehicle — the replacement stays
  // with the customer on THIS visit, so its RETURN dashboard check was not
  // asked. Stamped on the pair; asked again on the visit that brings it back.
  replacementStaysOut: z.boolean().optional(),
  majorJobClaim: z.string().max(50).optional(),
  numberOfDetail: z.number().int().min(1).max(99).optional(),
});

/**
 * POST /api/mobile/assignments/[id]/return
 *
 * The CCR taps Return — they have handed the vehicle back (the Ready-To-Return
 * leg). Stamps returnedAt/returnedBy on the caller's CURRENT visit and logs a
 * MOBILE_RETURNED runner event so the CCE sees it in CCR/SRT Progress.
 *
 * Ordering: a visit can only be returned after it was collected — the vehicle
 * has to be in the CCR's hands first. Mobile disables the button, this is the
 * server-side half of the same rule.
 *
 * Idempotent — a visit already returned succeeds without changes.
 */

/** Match a pair to the caller — email is the stable key; name is the legacy
 *  fallback (mirrors mapDetailingRow in ../../route.ts). */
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
    // Older clients post an empty body (or none) — both parse to no flags.
    const body = await request.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid body' },
        { status: 400 },
      );
    }
    const replacementStaysOut = parsed.data.replacementStaysOut === true;

    const readPool = await getReadPool();
    const userResult = await readPool
      .request()
      .input('email', sql.VarChar(256), mobileUser.email.toLowerCase())
      .query<{ full_name: string | null }>(
        `SELECT TOP 1 full_name FROM users WHERE LOWER(email) = @email`,
      );
    const returnedBy =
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

    // Stamp the caller's current visit — first outstanding pair not yet
    // returned. Same accepted read-modify-write race as the other per-visit
    // stamps.
    const meName = (mobileUser.fullName ?? '').trim().toLowerCase();
    const meEmail = (mobileUser.email ?? '').trim().toLowerCase();
    const pairs = normalizeWorkshopScopes(job.workshop_scopes);
    const now = new Date();
    const target = pairs.find(
      (p) =>
        pairIsMine(p, meName, meEmail) &&
        p.completed !== true &&
        p.unsuccessful !== true &&
        !p.returnedAt,
    );
    // Collected first — returning a vehicle the CCR never took is a mis-tap.
    if (target && !target.collectedAt) {
      return NextResponse.json(
        {
          success: false,
          error: 'Mark the vehicle collected before returning it',
          code: 'NOT_COLLECTED',
        },
        { status: 409 },
      );
    }
    let returnedScope: string | null = null;
    let claimVisit = false;
    // Stable visit number of the returned pair (same numbering as the mobile
    // card's assignedPairSeq / the filed report's visit_seq).
    const visitSeq = target ? (withPairSeqs(pairs)[pairs.indexOf(target)]?.seq ?? null) : null;
    if (target) {
      target.returnedAt = now.toISOString();
      target.returnedBy = returnedBy;
      if (replacementStaysOut) {
        target.replacementKeptAt = now.toISOString();
        target.replacementKeptBy = returnedBy;
      }
      // The Return press ends the CCR's field work on this visit — auto-claim
      // the trip incentive, once per pair ever (a later scope-completed press
      // sees the stamp and skips).
      claimVisit = !target.incentiveClaimedAt;
      if (claimVisit) target.incentiveClaimedAt = now.toISOString();
      returnedScope = target.scope || target.workshop || null;
      await pool
        .request()
        .input('id', sql.NVarChar(100), id)
        .input('scopes', sql.NVarChar(sql.MAX), JSON.stringify(pairs))
        .query(
          `UPDATE fc_detailing_jobs SET workshop_scopes = @scopes, updated_at = GETDATE() WHERE id = @id`,
        );
    }

    if (claimVisit) {
      try {
        await autoClaimScopeVisit({
          jobId: id,
          mobileUserId: mobileUser.id,
          email: mobileUser.email,
          fullName: mobileUser.fullName,
          visitSeq,
        });
      } catch (claimErr) {
        console.error('[mobile return] auto-claim failed:', claimErr);
      }
    }

    if (parsed.data.majorJobClaim || parsed.data.numberOfDetail) {
      try {
        await stampMajorJobClaim({
          jobId: id,
          mobileUserId: mobileUser.id,
          email: mobileUser.email,
          majorJobClaim: parsed.data.majorJobClaim,
          numberOfDetail: parsed.data.numberOfDetail,
        });
      } catch (claimErr) {
        console.error('[mobile return] major-job claim stamp failed:', claimErr);
      }
    }

    // CCE progress timeline event (best-effort) — MOBILE_RETURNED on the job's
    // latest live runner token. Undispatched pool jobs have no token.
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
          .input('event_type', sql.VarChar(20), 'MOBILE_RETURNED')
          .input(
            'remarks',
            sql.NVarChar(1000),
            (returnedScope
              ? `Vehicle returned: ${returnedScope} — ${returnedBy}`
              : `Vehicle returned by ${returnedBy}`) +
              (replacementStaysOut ? ' · Replacement stays with customer' : ''),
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
          status: 'DELIVERED',
          createdAt: now.toISOString(),
        });
      }
    } catch (eventErr) {
      console.error('[mobile return] progress event failed:', eventErr);
    }

    return NextResponse.json({
      success: true,
      data: { returnedBy, visitReturned: true },
    });
  } catch (error) {
    console.error('[mobile return] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to mark the vehicle returned' },
      { status: 500 },
    );
  }
}
