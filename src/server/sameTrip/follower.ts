// Same Trip pay enforcement helper. A visit is a "follower" when it is a later
// visit of a linked trip (same CCR, same SGT day) already led by an earlier
// visit: it pays $0 and does not count as a Job. Every pay path asks here (or
// reads `facts.sameTrip` from the evaluation it already ran).
//
// Column absent (scripts/add-same-trip-column.ts not run) or the job unlinked
// -> false after at most one cheap query, so unlinked jobs behave as before.
import { sql } from '@/lib/db';
import type { VisitOutcome } from '@/lib/claimEligibility';
import { recordJobAction } from '@/server/detailing/jobActions';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { sgDateString } from '@/lib/sgTime';
import { evaluateVisit, loadDayVisits, visitPaidAt, type CcrIdentity } from '@/server/claims/visitDay';
import { currentPairOf } from '@/server/claims/visitEligibility';
import { hasSameTripColumn } from './schema';

type Pool = { request: () => sql.Request };

/** The job's Same Trip id; null when unlinked, missing, or the column is absent. */
export async function loadJobTripId(pool: Pool, jobId: string): Promise<string | null> {
  if (!(await hasSameTripColumn(pool))) return null;
  const r = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ same_trip_id: string | null }>('SELECT same_trip_id FROM fc_detailing_jobs WHERE id = @id');
  return r.recordset[0]?.same_trip_id?.trim() || null;
}

export interface FollowerArgs {
  jobId: string;
  who: CcrIdentity;
  seq: number | null;
  startedAt: string | null;
  outcome: VisitOutcome;
  /** SGT day (yyyy-MM-dd) the VISIT counts in (its completedAt / failure at); defaults to today. */
  dayIso?: string;
  /** The job's trip id when the caller already has it (skips a query). */
  tripId?: string | null;
  /** Exact completion/failure instant of the visit, when known. */
  at?: string;
}

/**
 * True when this visit is a later visit of a trip already led that SGT day.
 * A DB error never blocks pay: it logs and answers false (pay normally).
 */
export async function isSameTripFollower(pool: Pool, args: FollowerArgs): Promise<boolean> {
  try {
    const tripId = args.tripId !== undefined ? args.tripId : await loadJobTripId(pool, args.jobId);
    if (!tripId) return false;
    const visits = await loadDayVisits(pool, args.who, args.dayIso);
    const facts = evaluateVisit(
      visits,
      { jobId: args.jobId, seq: args.seq, startedAt: args.startedAt, tripId, ...(args.at ? { at: args.at } : {}) },
      args.outcome,
    );
    return facts.sameTrip === true;
  } catch (err) {
    console.error(`[same trip] follower check failed (job ${args.jobId}) — paying normally:`, err);
    return false;
  }
}

/**
 * Follower check for a filed report: finds the visit the report belongs to
 * (its visitSeq, else the CCR's current pair) and evaluates it on THAT visit's
 * own SGT day — the day it was paid (visitPaidAt: Return press, Back-To-Back
 * confirm or Completed Job) — so a report filed between Return and Completed
 * Job, late, or flushed from the offline queue the next morning is judged like
 * the visit was. Never throws.
 */
export async function isReportVisitFollower(
  pool: Pool,
  args: { jobId: string; who: CcrIdentity; visitSeq: number | null; fallbackDayIso?: string },
): Promise<boolean> {
  try {
    if (!(await hasSameTripColumn(pool))) return false;
    const r = await pool
      .request()
      .input('id', sql.NVarChar(100), args.jobId)
      .query<{ workshop_scopes: string | null; same_trip_id: string | null }>(
        'SELECT workshop_scopes, same_trip_id FROM fc_detailing_jobs WHERE id = @id',
      );
    const row = r.recordset[0];
    const tripId = row?.same_trip_id?.trim() || null;
    if (!tripId) return false;
    const pairs = normalizeWorkshopScopes(row?.workshop_scopes ?? null);
    const pick = (args.visitSeq != null ? pairs.find((p) => p.seq === args.visitSeq) : undefined)
      ?? currentPairOf(pairs, args.who);
    // A linked visit counts from the moment it was paid (Return press /
    // Back-To-Back confirm / Completed Job) — the same instant visitDay uses.
    const paidAt = pick ? visitPaidAt(pick) : null;
    const done = paidAt ? new Date(paidAt) : null;
    return await isSameTripFollower(pool, {
      jobId: args.jobId,
      who: args.who,
      seq: pick?.seq ?? args.visitSeq,
      startedAt: pick?.startedAt ?? null,
      outcome: 'COMPLETED',
      tripId,
      ...(done && paidAt && !Number.isNaN(done.getTime())
        ? { dayIso: sgDateString(done), at: paidAt }
        : args.fallbackDayIso ? { dayIso: args.fallbackDayIso } : {}),
    });
  } catch (err) {
    console.error(`[same trip] report follower check failed (job ${args.jobId}) — paying normally:`, err);
    return false;
  }
}

/** History line explaining why a Same Trip follower earned $0. Best-effort. */
export function recordSameTripZeroPay(args: {
  jobId: string;
  actorEmail: string | null;
  actorName: string | null;
}): void {
  recordJobAction({
    jobId: args.jobId,
    action: 'CLAIM_TIER_ADJUSTED',
    reason: 'Same trip — pays $0 (counted on the trip\'s first visit)',
    detail: null,
    actorEmail: args.actorEmail,
    actorName: args.actorName,
  }).catch((err) => console.error('[same trip] history row failed:', err));
}
