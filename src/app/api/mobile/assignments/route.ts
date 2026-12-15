import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getVehiclesWithClosedOpenRentalHandoff } from '@/server/closeRental';
import {
  normalizeWorkshopScopes,
  withPairSeqs,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { isStillInvolved } from '@/lib/mobile/assignmentVisibility';
import {
  mobileDetailingColumns,
  VEHICLE_FLEET_JOIN,
  CUSTODY_APPLY,
  mapDetailingRow,
  attachEffectiveReports,
  type AssignmentCard,
  type DetailingCard,
  type EffectiveReportRow,
} from '@/server/mobile/detailingCard';
import { attachEarlyJobs } from '@/server/claims/earlyJobView';
import { attachBackToBack } from '@/server/backToBack/cardLinks';

/**
 * GET /api/mobile/assignments
 *
 * Returns the driver's open queue. Combines two sources:
 *
 *   1. BreakdownCase rows where assigned_to → web User matching this mobile
 *      user's email. Legacy linkage retained for breakdowns already routed
 *      via Recoveries → Dispatch.
 *
 *   2. fc_mobile_dispatches rows where mobile_user_id = caller. Generic
 *      polymorphic link supporting DETAILING / ACCIDENT / future case types
 *      that don't have a typed FK on the source table.
 *
 * Output shape is a tagged-union DTO consumed by the Android app's
 * AssignmentDto. The `type` field selects which form the app opens on tap.
 */

/** Completed tab: one card per completed visit (-01, -02, …), not one per
 *  job — a 4-visit job must show all four history entries. Clones the base
 *  card with each visit's own seq/scope/completion stamp; the -NN suffix is
 *  stamped later by stampAssignedDetailNos from assignedPairSeq. */
function expandCompletedVisits(
  card: DetailingCard,
  j: Record<string, unknown>,
  ccrName: string | null,
  ccrEmail: string | null,
): DetailingCard[] {
  const pairs = withPairSeqs(normalizeWorkshopScopes(
    typeof j.workshop_scopes === 'string' ? j.workshop_scopes : null,
  ));
  const meName = (ccrName ?? '').trim().toLowerCase();
  const meEmail = (ccrEmail ?? '').trim().toLowerCase();
  const mineCompleted = pairs.filter((p) => {
    const pe = (p.ccrEmail ?? '').trim().toLowerCase();
    const isMine = pe
      ? meEmail !== '' && pe === meEmail
      : meName !== '' && (p.ccr ?? '').trim().toLowerCase() === meName;
    return isMine && p.completed === true;
  });
  if (mineCompleted.length <= 1) return [card];
  return mineCompleted.map((p) => ({
    ...card,
    assignedPairSeq: p.seq ?? null,
    assignedScope: (p.scope ?? '').trim() || null,
    // Per-visit completion stamp when the pair carries one — keeps the
    // newest-first sort honest across a job's multiple visits.
    completedAt: p.completedAt ?? card.completedAt,
  }));
}

/** Per-CCR job number: `{jobRef|detailNo}-NN`. Runs AFTER enrichJobRefs so
 *  the runner job_ref (e.g. CRSVC00037) is the preferred base. */
function stampAssignedDetailNos(cards: AssignmentCard[]): void {
  for (const c of cards) {
    if (c.type !== 'DETAILING' || c.assignedPairSeq == null) continue;
    const base = c.jobRef || c.detailNo;
    if (base) c.assignedDetailNo = `${base}-${String(c.assignedPairSeq).padStart(2, '0')}`;
  }
}

/** Completed tab: this CCR's effective (un-amended, non-auto) filed report
 *  per visit, so the card can offer "Amend claim". One query, IN-list capped
 *  at EFFECTIVE_REPORT_ID_CAP job ids (the tab itself tops out at 300 rows). */
const EFFECTIVE_REPORT_ID_CAP = 500;

async function loadEffectiveReports(
  pool: Awaited<ReturnType<typeof getReadPool>>,
  mobileUserId: string,
  jobIds: readonly string[],
): Promise<EffectiveReportRow[]> {
  if (jobIds.length === 0) return [];
  if (jobIds.length > EFFECTIVE_REPORT_ID_CAP) {
    console.warn(
      `[mobile-assignments] effective-report lookup truncated to ${EFFECTIVE_REPORT_ID_CAP} of ${jobIds.length} jobs`,
    );
  }
  const ids = jobIds.slice(0, EFFECTIVE_REPORT_ID_CAP);
  const req = pool.request();
  req.input('user', sql.NVarChar(100), mobileUserId);
  const inParams = ids.map((id, i) => {
    req.input(`j${i}`, sql.NVarChar(100), id);
    return `@j${i}`;
  });
  const res = await req.query<EffectiveReportRow>(
    `SELECT dr.id, dr.detailing_job_id, dr.visit_seq, dr.number_of_detail, dr.major_job_claim,
            dr.total_trip_allowance, dr.failed_at, s.approval_status, dr.vehicle_expenses
     FROM detailing_reports dr
     LEFT JOIN fc_runner_submissions s
       ON s.job_id = dr.detailing_job_id AND s.mobile_user_id = dr.mobile_user_id
     WHERE dr.mobile_user_id = @user AND dr.auto_claimed = 0 AND dr.superseded_at IS NULL
       AND dr.detailing_job_id IN (${inParams.join(', ')})`,
  );
  return res.recordset;
}

// Per-IN-query parameter cap. Cards span two sources (Prisma breakdowns +
// raw detailing), so jobRef enrichment cannot be folded cleanly into the
// detailing SELECT; instead the IN(...) lookup is batched to stay well under
// SQL Server's 2100-parameter ceiling and bound the query size per poll.
const JOB_REF_BATCH_SIZE = 500;

/** Stamp each card's jobRef from fc_runner_tokens (in place). */
async function enrichJobRefs(
  pool: Awaited<ReturnType<typeof getReadPool>>,
  cards: AssignmentCard[],
): Promise<void> {
  if (cards.length === 0) return;

  const batchCount = Math.ceil(cards.length / JOB_REF_BATCH_SIZE);
  const lookups = await Promise.all(
    Array.from({ length: batchCount }, (_, b) => {
      const batch = cards.slice(b * JOB_REF_BATCH_SIZE, (b + 1) * JOB_REF_BATCH_SIZE);
      const tokenReq = pool.request();
      const inParams = batch.map((c, i) => {
        tokenReq.input(`id${i}`, sql.NVarChar(100), c.id);
        return `@id${i}`;
      });
      return tokenReq.query<{ job_id: string; job_ref: string }>(
        `SELECT job_id, MAX(job_ref) AS job_ref
         FROM fc_runner_tokens
         WHERE job_id IN (${inParams.join(',')})
         GROUP BY job_id`,
      );
    }),
  );
  const refMap = new Map<string, string>(
    lookups.flatMap((res) => res.recordset.map((r) => [r.job_id, r.job_ref] as [string, string])),
  );

  for (const card of cards) {
    card.jobRef = refMap.get(card.id) ?? null;
    if (card.type === 'DETAILING' && !card.detailNo) {
      card.detailNo = card.jobRef;
    }
  }
}

/** Build a parameterized `AND j.id IN (...)` filter scoping detailing rows to a
 *  mobile user's dispatches. `null` = admin (no restriction); `[]` = restrict to
 *  nothing. Binds the inputs onto the given request. */
function detailingIdFilter(req: sql.Request, ids: string[] | null): string {
  if (ids === null) return '';
  if (ids.length === 0) return ' AND 1 = 0';
  const params = ids.map((id, i) => {
    const p = `dsid${i}`;
    req.input(p, sql.NVarChar(100), id);
    return `@${p}`;
  });
  return ` AND j.id IN (${params.join(', ')})`;
}

export async function GET(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    // Scope jobs to the CCR/SRT they were assigned to (fc_mobile_dispatches,
    // written when a CCE sends/dispatches a job). Admins/managers see all.
    const isAdmin = mobileUser.role === 'super_admin' || mobileUser.role === 'branch_manager';
    let detailingIds: string[] | null = null; // null = no restriction (admin)
    let breakdownIds: string[] | null = null;
    if (!isAdmin) {
      const dispatches = await db.mobileDispatch.findMany({
        where: { mobileUserId: mobileUser.id, status: { notIn: ['CANCELLED', 'COMPLETED'] } },
        select: { caseType: true, caseId: true },
      });
      detailingIds = [];
      breakdownIds = [];
      for (const d of dispatches) {
        if (d.caseType === 'DETAILING') detailingIds.push(d.caseId);
        else if (d.caseType === 'BREAKDOWN' || d.caseType === 'ACCIDENT') breakdownIds.push(d.caseId);
      }
      // A breakdown dispatch also grants the SOURCE detailing job (the CRSR
      // planner row the case was replicated from) — the Recoveries Form loads
      // that job through this feed, and recovery dispatches are only ever
      // written against the case id.
      if (breakdownIds.length > 0) {
        const sourceLinks = await db.breakdownCase.findMany({
          where: { id: { in: breakdownIds }, sourceDetailingJobId: { not: null } },
          select: { sourceDetailingJobId: true },
        });
        const seen = new Set(detailingIds);
        for (const link of sourceLinks) {
          if (link.sourceDetailingJobId && !seen.has(link.sourceDetailingJobId)) {
            seen.add(link.sourceDetailingJobId);
            detailingIds.push(link.sourceDetailingJobId);
          }
        }
      }
    }
    const out: AssignmentCard[] = [];

    // ── Completed history (?completed=1) ──────────────────────────────────
    // Detailing jobs only — breakdown cases are skipped entirely.
    const completedOnly =
      new URL(request.url).searchParams.get('completed') === '1';
    if (completedOnly) {
      // The active id list excludes COMPLETED dispatches — the completed tab
      // needs them (a submitted job marks its dispatch COMPLETED), so build
      // its own list dropping only CANCELLED.
      let completedIds: string[] | null = null;
      if (!isAdmin) {
        const doneDispatches = await db.mobileDispatch.findMany({
          where: { mobileUserId: mobileUser.id, status: { not: 'CANCELLED' } },
          select: { caseType: true, caseId: true },
        });
        completedIds = doneDispatches.flatMap((d) =>
          d.caseType === 'DETAILING' ? [d.caseId] : [],
        );
        // Breakdown dispatches grant their source detailing job here too —
        // a finished Recoveries Form job must stay loadable from history.
        const doneBreakdownIds = doneDispatches.flatMap((d) =>
          d.caseType === 'BREAKDOWN' || d.caseType === 'ACCIDENT' ? [d.caseId] : [],
        );
        if (doneBreakdownIds.length > 0) {
          const sourceLinks = await db.breakdownCase.findMany({
            where: { id: { in: doneBreakdownIds }, sourceDetailingJobId: { not: null } },
            select: { sourceDetailingJobId: true },
          });
          const seenDone = new Set(completedIds);
          for (const link of sourceLinks) {
            if (link.sourceDetailingJobId && !seenDone.has(link.sourceDetailingJobId)) {
              seenDone.add(link.sourceDetailingJobId);
              completedIds.push(link.sourceDetailingJobId);
            }
          }
        }
      }

      const pool = await getReadPool();
      const req = pool.request();
      const filter = detailingIdFilter(req, completedIds);
      const result = await req.query(
        `SELECT TOP 100 ${await mobileDetailingColumns()}
         FROM fc_detailing_jobs j
         LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = j.replacement_vehicle
         ${VEHICLE_FLEET_JOIN}
         ${CUSTODY_APPLY}
         WHERE j.status = 'COMPLETED'${filter}
         ORDER BY j.updated_at DESC`,
      );
      for (const j of result.recordset as Record<string, unknown>[]) {
        const card = mapDetailingRow(j, mobileUser.fullName, mobileUser.email, 'completed');
        out.push(...expandCompletedVisits(card, j, mobileUser.fullName, mobileUser.email));
      }

      // Also surface OPEN jobs where THIS CCR already completed at least one
      // of their workshop visits — that visit belongs in their history even
      // while the job stays open (for other CCRs, or their own next visit).
      const openReq = pool.request();
      const openFilter = detailingIdFilter(openReq, completedIds);
      const openResult = await openReq.query(
        `SELECT TOP 200 ${await mobileDetailingColumns()}
         FROM fc_detailing_jobs j
         LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = j.replacement_vehicle
         ${VEHICLE_FLEET_JOIN}
         ${CUSTODY_APPLY}
         WHERE (j.status IS NULL OR j.status NOT IN ('COMPLETED', 'CANCELLED'))
           AND j.workshop_scopes IS NOT NULL${openFilter}
         ORDER BY j.updated_at DESC`,
      );
      for (const j of openResult.recordset as Record<string, unknown>[]) {
        const card = mapDetailingRow(j, mobileUser.fullName, mobileUser.email, 'completed');
        if (card.workshopPairs.some((p) => p.mine && p.completed)) {
          out.push(...expandCompletedVisits(card, j, mobileUser.fullName, mobileUser.email));
        }
      }

      // Newest first across both sources (whole-job + scope-only completions).
      out.sort((a, b) => {
        const at = a.type === 'DETAILING' ? a.completedAt ?? '' : '';
        const bt = b.type === 'DETAILING' ? b.completedAt ?? '' : '';
        return bt.localeCompare(at);
      });

      await enrichJobRefs(pool, out);
      stampAssignedDetailNos(out);
      // Every card on this tab is a DETAILING card (breakdowns are skipped).
      const completedCards = out.filter((c): c is DetailingCard => c.type === 'DETAILING');
      const reportRows = await loadEffectiveReports(
        pool,
        mobileUser.id,
        [...new Set(completedCards.map((c) => c.id))],
      );
      const withReports: AssignmentCard[] = attachEffectiveReports(completedCards, reportRows);
      return NextResponse.json({ success: true, data: withReports }, {
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    // Breakdown/accident cases belong on the Recovery tab (GET /api/mobile/recoveries)
    // and the SRT form falls back to GET /api/mobile/recoveries/:id. Shipping them
    // here doubled SQL work on every Jobs poll and the client discarded them.

    // ── OPEN detailing jobs (anything not COMPLETED / CANCELLED / FAILED) ─
    // Read fc_detailing_jobs directly — the dispatch link is irrelevant now
    // that runners share one queue. Both detailingJobId and dispatchId are
    // optional on the report endpoint, so dispatchId can be left blank.
    const pool = await getReadPool();
    const req = pool.request();
    const filter = detailingIdFilter(req, detailingIds);
    const result = await req.query(
      `SELECT TOP 200 ${await mobileDetailingColumns()}
       FROM fc_detailing_jobs j
       LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = j.replacement_vehicle
         ${VEHICLE_FLEET_JOIN}
       ${CUSTODY_APPLY}
       WHERE (j.status IS NULL OR j.status NOT IN ('COMPLETED', 'CANCELLED', 'FAILED'))${filter}
       ORDER BY j.job_date DESC`,
    );

    for (const j of result.recordset as Record<string, unknown>[]) {
      const card = mapDetailingRow(j, mobileUser.fullName, mobileUser.email);
      // This CCR finished every pair assigned to them — their work here is
      // done, so the job leaves their active queue (it stays open on the
      // planner until all pairs complete and the report is submitted).
      if (card.assignedPairSeq != null && card.assignedScopeCompleted) continue;
      // Stale dispatch: the planner reassigned every attributed pair to other
      // CCRs and neither pick-up-by nor attended-by names this caller — their
      // DISPATCHED row still grants access, but the job is no longer theirs.
      // Admins keep the full view.
      if (!isAdmin && !isStillInvolved(card, mobileUser.fullName)) continue;
      out.push(card);
    }

    const openRentalCards = out.filter(
      (c): c is DetailingCard => c.type === 'DETAILING' && c.isOpenRental && Boolean(c.vehicleNumber),
    );
    if (openRentalCards.length > 0) {
      const closedHandoffs = await getVehiclesWithClosedOpenRentalHandoff(
        openRentalCards.map((c) => c.vehicleNumber as string),
      );
      if (closedHandoffs.size > 0) {
        const filtered = out.filter((c) => {
          if (c.type !== 'DETAILING' || !c.isOpenRental || !c.vehicleNumber) return true;
          return !closedHandoffs.has(c.vehicleNumber.toUpperCase());
        });
        out.length = 0;
        out.push(...filtered);
      }
    }

    // ── 3. Enrich each card with its job ref from fc_runner_tokens ─────────
    await enrichJobRefs(pool, out);
    stampAssignedDetailNos(out);
    const withEarly = await attachEarlyJobs(pool, out, { email: mobileUser.email, name: mobileUser.fullName ?? null })
      .catch((err) => {
        console.error('[mobile-assignments] early job attach failed:', err);
        return out;
      });
    // Back-To-Back facts (feature switch + source / B job links); never fails the feed.
    const cards = await attachBackToBack(pool, withEarly);

    return NextResponse.json({ success: true, data: cards }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('[mobile-assignments] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load assignments' },
      { status: 500 },
    );
  }
}
