/**
 * CCE Productivity band — pure fold over the same job rows the Daily Jobs band
 * uses, grouped by the creator resolved from the JOB_CREATED action.
 *
 * "Manpower vs productivity" is the point: how many CCEs actually created work
 * in a bucket, and how many jobs each of them carried. A CCE counts as active
 * for a bucket only when they created at least one job in it, so the average
 * never flatters a day where half the desk was off.
 */
import { bucketKeys, bucketLabel, bucketOf } from './buckets';
import { categoryOf } from './identity';
import type { CcePayload, CceRow, HeatMatrix, ManpowerPoint, Window } from './types';

/** A job row plus the creator's email — `cce` is already COALESCEd to a display name. */
export interface CceSource {
  id: string;
  ref: string | null;
  slot: string | null;
  status: string | null;
  createdAt: string;
  updatedAt: string;
  vehicle: string | null;
  company: string | null;
  cce: string | null;
  cceEmail: string | null;
  crew: string[];
}

/** Jobs whose creator could not be resolved from actions, users or job_pic. */
export const UNASSIGNED = 'Unassigned';

const SPARK_DAYS = 30;

const round1 = (n: number) => Math.round(n * 10) / 10;
const nameOf = (row: CceSource) => String(row.cce ?? '').trim() || UNASSIGNED;

/** Shift a yyyy-mm-dd by whole days on the UTC calendar. */
function addDays(dateIso: string, days: number): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

interface Agg {
  name: string;
  email: string | null;
  month: number;
  today: number;
  days: Set<string>;
  perBucket: Map<string, number>;
  spark: number[];
}

function newAgg(name: string, email: string | null): Agg {
  return { name, email, month: 0, today: 0, days: new Set(), perBucket: new Map(), spark: Array(SPARK_DAYS).fill(0) };
}

/** Index into the 30-slot sparkline ending at `to`, or -1 when out of range. */
function sparkIndex(dateIso: string, sparkFrom: string, to: string): number {
  if (dateIso < sparkFrom || dateIso > to) return -1;
  const ms = Date.parse(`${dateIso}T00:00:00Z`) - Date.parse(`${sparkFrom}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

function toRow(agg: Agg, dispatchedByName: Readonly<Record<string, number>>): CceRow {
  return {
    name: agg.name,
    email: agg.email,
    month: agg.month,
    today: agg.today,
    activeDays: agg.days.size,
    avgPerActiveDay: agg.days.size > 0 ? round1(agg.month / agg.days.size) : 0,
    dispatched: dispatchedByName[(agg.email ?? '').toLowerCase()] ?? dispatchedByName[agg.name] ?? 0,
    spark: agg.spark,
  };
}

function buildManpower(keys: readonly string[], grain: Window['grain'], aggs: readonly Agg[]): ManpowerPoint[] {
  return keys.map((key) => {
    let activeCce = 0;
    let jobs = 0;
    for (const a of aggs) {
      const n = a.perBucket.get(key) ?? 0;
      if (n > 0) {
        activeCce += 1;
        jobs += n;
      }
    }
    return { key, label: bucketLabel(key, grain), activeCce, jobs, avgPerCce: activeCce > 0 ? round1(jobs / activeCce) : 0 };
  });
}

function buildMatrix(keys: readonly string[], grain: Window['grain'], ordered: readonly Agg[]): HeatMatrix {
  return {
    rows: ordered.map((a) => a.name),
    cols: keys.map((k) => bucketLabel(k, grain)),
    matrix: ordered.map((a) => keys.map((k) => a.perBucket.get(k) ?? 0)),
  };
}

export function foldCce(
  rows: readonly CceSource[],
  window: Window,
  today: string,
  dispatchedByName: Readonly<Record<string, number>>,
): CcePayload {
  const jobs = window.cat === 'all'
    ? rows
    : rows.filter((r) => categoryOf(r.ref, r.slot).toLowerCase() === window.cat);

  const keys = bucketKeys(window.from, window.to, window.grain);
  const sparkFrom = addDays(window.to, -(SPARK_DAYS - 1));
  const aggs = new Map<string, Agg>();

  for (const job of jobs) {
    const name = nameOf(job);
    let agg = aggs.get(name);
    if (!agg) {
      agg = newAgg(name, job.cceEmail?.trim() || null);
      aggs.set(name, agg);
    }
    if (!agg.email && job.cceEmail) agg.email = job.cceEmail.trim() || null;

    const spark = sparkIndex(job.createdAt, sparkFrom, window.to);
    if (spark >= 0) agg.spark[spark] += 1;
    if (job.createdAt === today) agg.today += 1;
    if (job.createdAt < window.from || job.createdAt > window.to) continue;

    agg.month += 1;
    agg.days.add(job.createdAt);
    const key = bucketOf(job.createdAt, window.grain);
    agg.perBucket.set(key, (agg.perBucket.get(key) ?? 0) + 1);
  }

  // A CCE only appears in the sparkline range (created work just before the
  // window) carries no window volume — they are not on this window's board.
  const ordered = [...aggs.values()]
    .filter((a) => a.month > 0)
    .sort((a, b) => b.month - a.month || a.name.localeCompare(b.name));

  return {
    window,
    manpower: buildManpower(keys, window.grain, ordered),
    leaderboard: ordered.map((a) => toRow(a, dispatchedByName)),
    matrix: buildMatrix(keys, window.grain, ordered),
  };
}
