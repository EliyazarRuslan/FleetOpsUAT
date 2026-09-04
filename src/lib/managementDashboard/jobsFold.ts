/**
 * Daily Jobs band — pure fold over `fc_detailing_jobs` rows.
 *
 * Cohort model: every status count (completed, cancelled, failed, open) is
 * attributed to the bucket the job was CREATED in, so a bucket answers "of the
 * jobs raised that day, how many got done?" and completion % can never exceed
 * 100. Only the hero's "completed today" uses the completion date, which is
 * `updated_at` (the table has no `completed_at`, so a later status edit moves
 * it — documented caveat).
 */
import { bucketKeys, bucketLabel, bucketOf } from './buckets';
import { categoryOf, isOpenStatus, statusOf } from './identity';
import type { DailyJobsPayload, HeatMatrix, JobRow, JobsBucket, Window } from './types';

/** One `fc_detailing_jobs` row as the loader hands it over. Dates are yyyy-mm-dd SGT. */
export interface JobSource {
  id: string;
  ref: string | null;
  slot: string | null;
  status: string | null;
  createdAt: string;
  updatedAt: string;
  vehicle: string | null;
  company: string | null;
  cce: string | null;
  crew: string[];
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SLOT_COLS = ['0930', '1130', '1330', 'Breakdown', 'Other'];
const MAX_ROWS_PER_BUCKET = 200;

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
const inWindow = (date: string, w: Window) => date >= w.from && date <= w.to;

function emptyBucket(key: string, grain: Window['grain']): JobsBucket {
  return {
    key,
    label: bucketLabel(key, grain),
    created: 0, createdDetailing: 0, createdRecovery: 0,
    completed: 0, cancelled: 0, failed: 0, open: 0,
    completionPct: 0, failedPct: 0, cancelledPct: 0,
  };
}

/** Column index in the slot heat grid — the planner slots, then Breakdown, then everything else. */
function slotColumn(slot: string | null, category: JobRow['category']): number {
  if (category === 'RECOVERY') return SLOT_COLS.indexOf('Breakdown');
  const index = SLOT_COLS.indexOf(String(slot ?? '').trim().toUpperCase());
  return index >= 0 ? index : SLOT_COLS.indexOf('Other');
}

/** Monday-first weekday index of a yyyy-mm-dd. */
const weekdayIndex = (dateIso: string) => (new Date(`${dateIso}T00:00:00Z`).getUTCDay() + 6) % 7;

/** Cohort completion rate over an inclusive created-date range: completed ÷ (created − cancelled). */
function completionOver(rows: readonly JobSource[], from: string, to: string): number {
  let created = 0;
  let cancelled = 0;
  let completed = 0;
  for (const row of rows) {
    if (row.createdAt < from || row.createdAt > to) continue;
    created += 1;
    const status = statusOf(row.status);
    if (status === 'CANCELLED') cancelled += 1;
    else if (status === 'COMPLETED') completed += 1;
  }
  return pct(completed, created - cancelled);
}

function toJobRow(row: JobSource): JobRow {
  return {
    id: row.id,
    ref: row.ref,
    date: row.createdAt,
    slot: row.slot,
    category: categoryOf(row.ref, row.slot),
    vehicle: row.vehicle,
    company: row.company,
    cce: row.cce,
    crew: row.crew,
    status: row.status,
  };
}

function emptyHeat(): HeatMatrix {
  return { rows: [...WEEKDAYS], cols: [...SLOT_COLS], matrix: WEEKDAYS.map(() => SLOT_COLS.map(() => 0)) };
}

/** Previous yyyy-mm of a yyyy-mm month (mirrors `previousMonthOf` in src/server/timesheet/pulse.ts). */
function previousMonthOf(month: string): string {
  const [year, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(year, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Apply the category filter once, up front — every band below sees the same rows. */
const filterByCat = (rows: readonly JobSource[], cat: Window['cat']) =>
  cat === 'all' ? [...rows] : rows.filter((r) => categoryOf(r.ref, r.slot).toLowerCase() === cat);

export function foldJobs(
  rows: readonly JobSource[],
  window: Window,
  today: string,
  prevMonthRows: readonly JobSource[] = [],
): DailyJobsPayload {
  const jobs = filterByCat(rows, window.cat);
  const keys = bucketKeys(window.from, window.to, window.grain);
  const buckets = new Map(keys.map((k) => [k, emptyBucket(k, window.grain)]));
  const slotHeat = emptyHeat();
  const jobsByBucket: Record<string, JobRow[]> = {};

  for (const job of jobs) {
    const status = statusOf(job.status);
    const category = categoryOf(job.ref, job.slot);

    if (inWindow(job.createdAt, window)) {
      const b = buckets.get(bucketOf(job.createdAt, window.grain));
      if (b) {
        b.created += 1;
        if (category === 'RECOVERY') b.createdRecovery += 1;
        else b.createdDetailing += 1;
        if (status === 'COMPLETED') b.completed += 1;
        else if (status === 'CANCELLED') b.cancelled += 1;
        else if (status === 'FAILED') b.failed += 1;
        else b.open += 1;

        slotHeat.matrix[weekdayIndex(job.createdAt)][slotColumn(job.slot, category)] += 1;

        if (window.grain === 'day') {
          const list = (jobsByBucket[b.key] ??= []);
          if (list.length < MAX_ROWS_PER_BUCKET) list.push(toJobRow(job));
        }
      }
    }
  }

  for (const b of buckets.values()) {
    b.completionPct = pct(b.completed, b.created - b.cancelled);
    b.failedPct = pct(b.failed, b.created);
    b.cancelledPct = pct(b.cancelled, b.created);
  }

  const prevMonth = filterByCat(prevMonthRows, window.cat);
  const prev = previousMonthOf(window.month);

  return {
    window,
    hero: {
      // "Today" tiles only make sense while the window contains today; the
      // loader also hands over out-of-window open jobs (for the backlog), so a
      // past month would otherwise show today's open jobs but never its completions.
      createdToday: inWindow(today, window) ? jobs.filter((j) => j.createdAt === today).length : 0,
      completedToday: inWindow(today, window)
        ? jobs.filter((j) => statusOf(j.status) === 'COMPLETED' && j.updatedAt === today).length
        : 0,
      openBacklog: jobs.filter((j) => isOpenStatus(j.status)).length,
      completionPctMtd: completionOver(jobs, window.from, window.to),
      completionPctPrevMonth: completionOver(prevMonth, `${prev}-01`, `${prev}-31`),
    },
    buckets: keys.map((k) => buckets.get(k)!),
    slotHeat,
    jobsByBucket,
  };
}
