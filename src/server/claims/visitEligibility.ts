// Major-claim eligibility for a CCR's visit on one job — used by the mobile
// eligibility endpoint, the report submit and the failed-visit auto claim.
import { sql } from '@/lib/db';
import {
  normalizeWorkshopScopes,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import {
  allowedTier,
  ineligibleReason,
  type ClaimTier,
  type VisitFacts,
  type VisitOutcome,
} from '@/lib/claimEligibility';
import { hasEarlyJobSchema } from './earlyJobStore';
import { hasSameTripColumn, sameTripSelect } from '@/server/sameTrip/schema';
import { earlyPairIndex, evaluateVisit, isCcrPair, loadDayVisits, type CcrIdentity, type DayJobRow } from './visitDay';

type Pool = { request: () => sql.Request };

export interface VisitEligibility {
  facts: VisitFacts;
  allowed: ClaimTier | null;
  /** Why no tier is allowed; null when one is. */
  reason: string | null;
}

/**
 * The pair a claim is for: the CCR's first open visit, else (a Ready To
 * Return submit after Completed Job) their most recently completed one.
 */
export function currentPairOf(pairs: readonly WorkshopScopePair[], who: CcrIdentity): WorkshopScopePair | null {
  const mine = pairs.filter((p) => isCcrPair(p, who));
  const open = mine.find((p) => !p.completed && !p.unsuccessful);
  const latestDone = mine
    .filter((p) => p.completed && p.completedAt)
    .sort((a, b) => new Date(b.completedAt as string).getTime() - new Date(a.completedAt as string).getTime())[0];
  return open ?? latestDone ?? null;
}

/** The visit a claim is for (see currentPairOf). */
export function currentVisitOf(
  pairs: readonly WorkshopScopePair[],
  who: CcrIdentity,
): { seq: number | null; startedAt: string | null } | null {
  const pick = currentPairOf(pairs, who);
  return pick ? { seq: pick.seq ?? null, startedAt: pick.startedAt ?? null } : null;
}

function toIso(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  if (typeof v === 'string' && v.trim()) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

async function jobTripId(pool: Pool, jobId: string): Promise<string | null> {
  const r = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ same_trip_id: string | null }>('SELECT same_trip_id FROM fc_detailing_jobs WHERE id = @id');
  return r.recordset[0]?.same_trip_id?.trim() || null;
}

export interface ExplicitVisit {
  seq: number;
  startedAt: string | null;
  /** The SGT day (yyyy-MM-dd) the visit counts in. */
  dayIso: string;
  /** Job 0 override — the tag the visit will have once a Traffic decision lands. */
  early?: boolean;
}

/**
 * Evaluate the CCR's current visit on `jobId`. Legacy jobs without pairs use
 * the job-level Start stamp (attended_at) as the visit start. With `visit`, that
 * exact pair is evaluated among ITS day's visits instead (a Traffic amendment
 * on a later day, or a CCR holding several pairs on the job).
 */
export async function resolveVisitEligibility(
  pool: Pool,
  jobId: string,
  who: CcrIdentity,
  outcome: VisitOutcome = 'COMPLETED',
  visit?: ExplicitVisit,
): Promise<VisitEligibility> {
  if (visit) {
    const visits = await loadDayVisits(pool, who, visit.dayIso);
    const tripId = (await hasSameTripColumn(pool)) ? await jobTripId(pool, jobId) : null;
    const facts = evaluateVisit(
      visits, { jobId, seq: visit.seq, startedAt: visit.startedAt, early: visit.early, tripId }, outcome,
    );
    return { facts, allowed: allowedTier(facts), reason: ineligibleReason(facts) };
  }
  const earlyCol = (await hasEarlyJobSchema(pool)) ? 'early_job' : 'CAST(NULL AS BIT) AS early_job';
  const tripCol = sameTripSelect(await hasSameTripColumn(pool));
  const job = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<DayJobRow & { attended_at: unknown }>(
      `SELECT id, workshop_scopes, attended_at, ${earlyCol}, ${tripCol}, detail_id, time_slot FROM fc_detailing_jobs WHERE id = @id`,
    );
  const row = job.recordset[0];
  const pairs = normalizeWorkshopScopes(row?.workshop_scopes ?? null);
  const pick = currentPairOf(pairs, who);
  const current = pick
    ? { seq: pick.seq ?? null, startedAt: pick.startedAt ?? null, early: row ? pairs.indexOf(pick) === earlyPairIndex(pairs, row) : false }
    : { seq: null, startedAt: toIso(row?.attended_at), early: false };
  const visits = await loadDayVisits(pool, who);
  const facts = evaluateVisit(visits, { jobId, ...current, tripId: row?.same_trip_id?.trim() || null }, outcome);
  return { facts, allowed: allowedTier(facts), reason: ineligibleReason(facts) };
}
