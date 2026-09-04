/**
 * Crew Performance band — pure fold over each CCR/SRT's assigned and completed
 * jobs for the window.
 *
 * A job is counted once per crew however many days or sources it arrives from
 * (a dispatch and a submitted report describe the same job), so both sides are
 * deduplicated by job id, keeping the earliest date for bucketing. "Assigned"
 * is the union of dispatched/paired jobs and completed jobs — a submitted
 * report proves the crew handled the job even when no dispatch row exists —
 * so completion % is always ≤ 100. Ranking is competition-style: equal
 * (completed, completion %) share a rank and the next crew skips the gap.
 */
import { bucketKeys, bucketLabel, bucketOf } from './buckets';
import type { CompletionTrendPoint, CrewPayload, CrewRow, Window } from './types';

/** One job touched by a crew member on a date. */
export interface CrewJob {
  date: string;
  jobId: string;
  recovery: boolean;
}

/** Everything the loader gathers for one crew member over the window. */
export interface CrewSource {
  mobileUserId: string;
  name: string;
  assigned: CrewJob[];
  completed: CrewJob[];
  /** Job ids whose job status is FAILED — intersected with `assigned`. */
  failedJobIds: string[];
  /** Timesheet worked days; 0 on a partial window. */
  workedDays: number;
  /** ot15 + ot20 hours; 0 on a partial window. */
  otHours: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);

/** Distinct jobs by id, earliest date wins — the same job may arrive twice. */
function distinctJobs(jobs: readonly CrewJob[], cat: Window['cat']): CrewJob[] {
  const byId = new Map<string, CrewJob>();
  for (const job of jobs) {
    if (cat === 'recovery' && !job.recovery) continue;
    if (cat === 'detailing' && job.recovery) continue;
    const seen = byId.get(job.jobId);
    if (!seen || job.date < seen.date) byId.set(job.jobId, job);
  }
  return [...byId.values()];
}

/** Every job the crew handled (assigned ∪ completed), earliest date wins. */
function handledJobs(source: CrewSource, cat: Window['cat']): CrewJob[] {
  return distinctJobs([...source.assigned, ...source.completed], cat);
}

function toRow(source: CrewSource, cat: Window['cat']): CrewRow {
  const handled = handledJobs(source, cat);
  const completed = distinctJobs(source.completed, cat);
  const handledIds = new Set(handled.map((j) => j.jobId));
  return {
    mobileUserId: source.mobileUserId,
    name: source.name,
    assigned: handled.length,
    completed: completed.length,
    failed: new Set(source.failedJobIds.filter((id) => handledIds.has(id))).size,
    completionPct: pct(completed.length, handled.length),
    detailing: completed.filter((j) => !j.recovery).length,
    recovery: completed.filter((j) => j.recovery).length,
    workedDays: source.workedDays,
    avgPerWorkedDay: source.workedDays > 0 ? round1(completed.length / source.workedDays) : 0,
    otHours: source.otHours,
    rank: 0,
  };
}

/** Competition ranking — equal (completed, completion %) share a rank. */
function rankRows(rows: CrewRow[]): CrewRow[] {
  const sorted = [...rows].sort(
    (a, b) => b.completed - a.completed || b.completionPct - a.completionPct || a.name.localeCompare(b.name),
  );
  let rank = 0;
  let previous: CrewRow | null = null;
  return sorted.map((row, index) => {
    const tied = previous !== null && previous.completed === row.completed && previous.completionPct === row.completionPct;
    rank = tied ? rank : index + 1;
    previous = row;
    return { ...row, rank };
  });
}

function buildTrend(sources: readonly CrewSource[], window: Window): CompletionTrendPoint[] {
  const keys = bucketKeys(window.from, window.to, window.grain);
  const totals = new Map(keys.map((k) => [k, { assigned: 0, completed: 0 }]));
  // Cohort by the job's earliest (handled) date so completed never outruns assigned in a bucket.
  for (const source of sources) {
    const completedIds = new Set(distinctJobs(source.completed, window.cat).map((j) => j.jobId));
    for (const job of handledJobs(source, window.cat)) {
      if (job.date < window.from || job.date > window.to) continue;
      const slot = totals.get(bucketOf(job.date, window.grain));
      if (!slot) continue;
      slot.assigned += 1;
      if (completedIds.has(job.jobId)) slot.completed += 1;
    }
  }
  return keys.map((key) => {
    const t = totals.get(key)!;
    return {
      key,
      label: bucketLabel(key, window.grain),
      assigned: t.assigned,
      completed: t.completed,
      completionPct: pct(t.completed, t.assigned),
    };
  });
}

export function foldCrew(
  sources: readonly CrewSource[],
  window: Window,
  opts: { partial?: boolean } = {},
): CrewPayload {
  const rows: CrewRow[] = [];
  for (const source of sources) {
    const row = toRow(source, window.cat);
    if (row.assigned > 0 || row.completed > 0) rows.push(row);
  }
  return {
    window,
    leaderboard: rankRows(rows),
    completionTrend: buildTrend(sources, window),
    partial: opts.partial === true,
  };
}
