// A CCR's visits of one SGT day — the "Nth visit" behind major-claim
// eligibility (src/lib/claimEligibility.ts). Visits live only in the pair JSON
// (fc_detailing_jobs.workshop_scopes): a completed visit is the CCR's pair with
// `completedAt`; a failed one is a `failures[]` entry naming them. Both writers
// stamp ISO UTC, bucketed here by the Singapore calendar day.
import { sql } from '@/lib/db';
import { sgDateString, todaySg } from '@/lib/sgTime';
import {
  normalizeWorkshopScopes,
  type WorkshopFailure,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import type { VisitFacts, VisitOutcome } from '@/lib/claimEligibility';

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

function visitsOfPair(jobId: string, p: WorkshopScopePair, who: CcrIdentity, dayIso: string): DayVisit[] {
  const seq = p.seq ?? null;
  const out: DayVisit[] = [];
  if (p.completed && !p.unsuccessful && onDay(p.completedAt, dayIso) && matches(who, p.ccrEmail, p.ccr)) {
    out.push({ jobId, seq, at: p.completedAt as string, outcome: 'COMPLETED', startedAt: p.startedAt ?? null });
  }
  for (const f of p.failures ?? ([] as WorkshopFailure[])) {
    if (onDay(f.at, dayIso) && matches(who, f.ccrEmail, f.ccr)) {
      out.push({ jobId, seq, at: f.at, outcome: 'FAILED', startedAt: f.startedAt ?? null });
    }
  }
  return out;
}

/** The CCR's completed + failed visits on `dayIso`, earliest first. */
export function collectDayVisits(
  jobs: ReadonlyArray<{ id: string; workshop_scopes: string | null }>,
  who: CcrIdentity,
  dayIso: string,
): DayVisit[] {
  return jobs
    .flatMap((j) => normalizeWorkshopScopes(j.workshop_scopes).flatMap((p) => visitsOfPair(j.id, p, who, dayIso)))
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}

/**
 * Facts for one visit: its position among the day's visits when it is already
 * recorded there, otherwise the next position (it completes/fails now).
 */
export function evaluateVisit(
  visits: readonly DayVisit[],
  visit: { jobId: string; seq: number | null; startedAt: string | null },
  outcome: VisitOutcome,
): VisitFacts {
  const idx = visits.findIndex((v) => v.jobId === visit.jobId && v.seq === visit.seq && v.outcome === outcome);
  return { ordinal: idx >= 0 ? idx + 1 : visits.length + 1, startedAt: visit.startedAt, outcome };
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
  const result = await pool
    .request()
    .input('day', sql.VarChar(10), dayIso)
    .input('email', sql.NVarChar(300), email ? likePattern(email) : null)
    .input('name', sql.NVarChar(300), name ? likePattern(name) : null)
    .query<{ id: string; workshop_scopes: string | null }>(`
      SELECT id, workshop_scopes
      FROM fc_detailing_jobs
      WHERE updated_at >= CAST(@day AS DATETIME2)
        AND ((@email IS NOT NULL AND workshop_scopes LIKE @email ESCAPE '\\')
             OR (@name IS NOT NULL AND workshop_scopes LIKE @name ESCAPE '\\'))
    `);
  return collectDayVisits(result.recordset, who, dayIso);
}
