// A CCR's visits of one SGT day — the "Nth visit" behind major-claim
// eligibility (src/lib/claimEligibility.ts). Visits live only in the pair JSON
// (fc_detailing_jobs.workshop_scopes): a completed visit is the CCR's pair with
// `completedAt`; a failed one is a `failures[]` entry naming them. Both writers
// stamp ISO UTC, bucketed here by the Singapore calendar day.
//
// Job 0 (2026-10-19): the early visit of a job tagged Early Job is "Job 0" —
// it pays the Early Job $25 and never counts toward the 5th-job tier, so
// Job 1…5 are the visits after it.
import { sql } from '@/lib/db';
import { earlyVisitSeq } from '@/lib/claims/earlyJobMachine';
import { sgDateString, todaySg } from '@/lib/sgTime';
import {
  normalizeWorkshopScopes,
  withPairSeqs,
  type WorkshopFailure,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import type { VisitFacts, VisitOutcome } from '@/lib/claimEligibility';
import { hasEarlyJobSchema } from './earlyJobStore';
import { hasSameTripColumn, sameTripSelect } from '@/server/sameTrip/schema';

type Pool = { request: () => sql.Request };

export interface CcrIdentity {
  email: string;
  name: string | null;
}

export interface DayVisit {
  jobId: string;
  seq: number | null;
  /** When the visit was completed / failed (ISO). */
  at: string;
  outcome: VisitOutcome;
  startedAt: string | null;
  /** The early visit of a job tagged Early Job — Job 0, not counted. */
  early: boolean;
  /** The job's Same Trip link (shared by every job of the trip); null when unlinked. */
  tripId: string | null;
  /** A later visit of a trip already paid by an earlier visit of the same CCR/day. */
  sameTrip: boolean;
  /** Identifies the trip run this visit belongs to (the leader's key); null when unlinked / early. */
  runId: string | null;
}

/** A job row the day's visits are read from; the Early Job columns are optional. */
export interface DayJobRow {
  id: string;
  workshop_scopes: string | null;
  early_job?: boolean | number | null;
  same_trip_id?: string | null;
  detail_id?: string | null;
  time_slot?: string | null;
}

const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();

/** Email wins when both sides have one; otherwise (a legacy pair/failure, or
 *  a runner-link claimant known only by name) the name decides. */
function matches(who: CcrIdentity, email: string | undefined, name: string | undefined): boolean {
  const e = norm(email);
  const we = norm(who.email);
  if (e && we) return e === we;
  const n = norm(name);
  return Boolean(n) && (n === norm(who.name) || (we !== '' && n === we));
}

/** The pair is assigned to (or was completed by) this CCR. */
export function isCcrPair(p: WorkshopScopePair, who: CcrIdentity): boolean {
  return matches(who, p.ccrEmail, p.ccr);
}

function onDay(iso: string | undefined, dayIso: string): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  return !Number.isNaN(d.getTime()) && sgDateString(d) === dayIso;
}

/**
 * The instant a visit was PAID: the trip incentive's auto-claim stamp (Return
 * press, Back-To-Back confirm or Completed Job), else the Return press, else
 * Completed Job. Null while the visit has not been paid or completed.
 */
export function visitPaidAt(p: WorkshopScopePair): string | null {
  return p.incentiveClaimedAt || p.returnedAt || (p.completed ? p.completedAt : undefined) || null;
}

/** When a COMPLETED-outcome visit counts: unlinked → Completed Job (as before);
 *  linked → the moment it was paid, so a Return-claimed visit joins its trip
 *  before its Completed Job press (final review I-1). */
function completedVisitAt(p: WorkshopScopePair, tripId: string | null): string | null {
  if (p.unsuccessful) return null;
  if (!tripId) return p.completed ? p.completedAt ?? null : null;
  return visitPaidAt(p);
}

function visitsOfPair(
  jobId: string,
  p: WorkshopScopePair,
  who: CcrIdentity,
  dayIso: string,
  early: boolean,
  tripId: string | null,
): DayVisit[] {
  const seq = p.seq ?? null;
  const out: DayVisit[] = [];
  const doneAt = completedVisitAt(p, tripId);
  if (doneAt && onDay(doneAt, dayIso) && matches(who, p.ccrEmail, p.ccr)) {
    out.push({ jobId, seq, at: doneAt, outcome: 'COMPLETED', startedAt: p.startedAt ?? null, early, tripId, sameTrip: false, runId: null });
  }
  for (const f of p.failures ?? ([] as WorkshopFailure[])) {
    if (onDay(f.at, dayIso) && matches(who, f.ccrEmail, f.ccr)) {
      out.push({ jobId, seq, at: f.at, outcome: 'FAILED', startedAt: f.startedAt ?? null, early, tripId, sameTrip: false, runId: null });
    }
  }
  return out;
}

const isTagged = (v: DayJobRow['early_job']): boolean => v === true || Number(v) === 1;

/** Index (in array order) of the job's early pair, or -1 when the job is not tagged Early Job. */
export function earlyPairIndex(
  pairs: readonly WorkshopScopePair[],
  job: Pick<DayJobRow, 'early_job' | 'detail_id' | 'time_slot'>,
): number {
  if (!isTagged(job.early_job)) return -1;
  const seqed = withPairSeqs(pairs);
  const seq = earlyVisitSeq(seqed, job.detail_id ?? null, job.time_slot ?? null);
  return seq === null ? -1 : seqed.findIndex((p) => p.seq === seq);
}

/** The CCR's completed + failed visits on `dayIso`, earliest first. */
export function collectDayVisits(
  jobs: ReadonlyArray<DayJobRow>,
  who: CcrIdentity,
  dayIso: string,
): DayVisit[] {
  const sorted = jobs
    .flatMap((j) => {
      const pairs = normalizeWorkshopScopes(j.workshop_scopes);
      const earlyIdx = earlyPairIndex(pairs, j);
      const tripId = j.same_trip_id?.trim() || null;
      return pairs.flatMap((p, i) => visitsOfPair(j.id, p, who, dayIso, i === earlyIdx, tripId));
    })
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  // Same Trip runs: a trip's visits (this CCR, this day, non-early) group
  // greedily in time order. A run holds each job at most once; a visit whose
  // job is already in the current run starts a new run and leads it. The
  // leader pays and counts; later visits of OTHER jobs in the run follow.
  // Early visits keep their Job 0 behaviour — they never lead and never follow.
  const runs = new Map<string, { id: string; jobs: Set<string> }>();
  return sorted.map((v) => {
    if (v.early || !v.tripId) return v;
    const run = runs.get(v.tripId);
    if (run && !run.jobs.has(v.jobId)) {
      run.jobs.add(v.jobId);
      return { ...v, sameTrip: true, runId: run.id };
    }
    const id = `${v.jobId}:${v.seq}:${v.outcome}:${v.at}`;
    runs.set(v.tripId, { id, jobs: new Set([v.jobId]) });
    return { ...v, runId: id };
  });
}

/**
 * Facts for one visit: its Job number among the day's counted visits when it
 * is already recorded there, otherwise the next number (it completes/fails
 * now). An early visit is Job 0 and other early visits are skipped. `early`
 * overrides what the recorded visit says (a Traffic tag change in flight).
 */
export function evaluateVisit(
  visits: readonly DayVisit[],
  visit: {
    jobId: string; seq: number | null; startedAt: string | null; early?: boolean; tripId?: string | null;
    /** The exact completion/failure instant (ISO) — tells a pair's repeat failures apart. */
    at?: string;
  },
  outcome: VisitOutcome,
): VisitFacts {
  // The instant only tells repeat failures apart on a LINKED job; unlinked jobs match as before.
  const atMs = visit.at && visit.tripId ? new Date(visit.at).getTime() : null;
  const isSelf = (v: DayVisit) =>
    v.jobId === visit.jobId && v.seq === visit.seq && v.outcome === outcome &&
    (atMs === null || Number.isNaN(atMs) || new Date(v.at).getTime() === atMs);
  const recorded = visits.find(isSelf);
  const early = visit.early ?? recorded?.early ?? false;
  if (early) return { ordinal: 0, startedAt: visit.startedAt, outcome };
  const counted = visits.filter((v) => isSelf(v) || (!v.early && !v.sameTrip));
  const tripId = visit.tripId ?? recorded?.tripId ?? null;
  let runId: string | null = null;
  if (recorded) {
    runId = recorded.sameTrip ? recorded.runId : null;
  } else if (tripId !== null) {
    // Not recorded yet: joins the trip's current run unless its job is already in it.
    const last = [...visits].reverse().find((v) => !v.early && v.tripId === tripId);
    const inRun = last ? visits.filter((v) => v.runId === last.runId) : [];
    if (last && !inRun.some((v) => v.jobId === visit.jobId)) runId = last.runId;
  }
  if (runId) {
    const leader = visits.find((v) => v.runId === runId && !v.sameTrip);
    const lead = leader ? counted.indexOf(leader) + 1 : counted.length;
    return { ordinal: lead, startedAt: visit.startedAt, outcome, sameTrip: true };
  }
  const idx = counted.findIndex(isSelf);
  return { ordinal: idx >= 0 ? idx + 1 : counted.length + 1, startedAt: visit.startedAt, outcome };
}

/** `%value%` with LIKE wildcards escaped (paired with ESCAPE '\'). */
export function likePattern(value: string): string {
  return `%${value.replace(/[\\%_[]/g, (c) => `\\${c}`)}%`;
}

/**
 * Load the CCR's visits of the day. Candidates are jobs touched today (every
 * visit write bumps updated_at, SGT wall clock) whose scope JSON mentions the
 * CCR; the JSON is then parsed and matched precisely.
 */
export async function loadDayVisits(
  pool: Pool,
  who: CcrIdentity,
  dayIso: string = todaySg(),
): Promise<DayVisit[]> {
  const name = (who.name ?? '').trim();
  const email = who.email.trim();
  if (!email && !name) return [];
  const earlyCols = (await hasEarlyJobSchema(pool)) ? 'early_job' : 'CAST(NULL AS BIT) AS early_job';
  const tripCol = sameTripSelect(await hasSameTripColumn(pool));
  const result = await pool
    .request()
    .input('day', sql.VarChar(10), dayIso)
    .input('email', sql.NVarChar(300), email ? likePattern(email) : null)
    .input('name', sql.NVarChar(300), name ? likePattern(name) : null)
    .query<DayJobRow>(`
      SELECT id, workshop_scopes, ${earlyCols}, ${tripCol}, detail_id, time_slot
      FROM fc_detailing_jobs
      WHERE updated_at >= CAST(@day AS DATETIME2)
        AND ((@email IS NOT NULL AND workshop_scopes LIKE @email ESCAPE '\\')
             OR (@name IS NOT NULL AND workshop_scopes LIKE @name ESCAPE '\\'))
    `);
  return collectDayVisits(result.recordset, who, dayIso);
}
