// Early Job $25 — time rules on the Singapore wall clock.
// Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md (D2, D4, D5, R2)
import { sgDateString, sgMinutesOfDay } from '@/lib/sgTime';
import { EARLY_JOB_CUTOFF, EARLY_JOB_DEPART_OPENS, EARLY_JOB_TAG_LIMIT } from './earlyStart';

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const TAG_LIMIT_MIN = toMinutes(EARLY_JOB_TAG_LIMIT);
const OPENS_MIN = toMinutes(EARLY_JOB_DEPART_OPENS);
const CUTOFF_MIN = toMinutes(EARLY_JOB_CUTOFF);
/** A queued offline tap older than this is not trusted — the server clock is used. */
const MAX_OFFLINE_AGE_MS = 12 * 60 * 60 * 1000;
/** Phone/server clock skew tolerated; within it a tap counts as live. */
const SKEW_MS = 2 * 60 * 1000;

/**
 * Minutes since midnight for a Job Time. Same loose rules as the planner's
 * TimeCell: "09:15", "0930hrs", "9.30am", "1:30pm"; a range reads its start.
 */
export function parseJobTimeMinutes(raw: string | null | undefined): number | null {
  const m = (raw ?? '').trim().match(/^(\d{1,2})[:.]?(\d{2})?\s*(am|pm|hrs?)?/i);
  if (!m) return null;
  const suffix = (m[3] ?? '').toLowerCase();
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (suffix === 'pm' && h < 12) h += 12;
  if (suffix === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Job Time up to 09:15 — the only jobs that can carry the Early Job tag. */
export function isTaggableJobTime(raw: string | null | undefined): boolean {
  const mins = parseJobTimeMinutes(raw);
  return mins !== null && mins <= TAG_LIMIT_MIN;
}

/** Depart is open from 07:00 SGT on the job's day, and on any later day. */
export function departWindowOpen(at: Date, jobDate: string): boolean {
  const day = sgDateString(at);
  if (day !== jobDate) return day > jobDate;
  return sgMinutesOfDay(at) >= OPENS_MIN;
}

/** On time = departed on the job's SGT day, strictly before 08:30. */
export function departOutcome(at: Date, jobDate: string): 'ON_TIME' | 'LATE' {
  return sgDateString(at) === jobDate && sgMinutesOfDay(at) < CUTOFF_MIN ? 'ON_TIME' : 'LATE';
}

/** Signed minutes from 08:30 on the Depart's own day; negative = before. */
export function minutesFromCutoff(departedAt: string | null | undefined): number | null {
  if (!departedAt) return null;
  const d = new Date(departedAt);
  return Number.isNaN(d.getTime()) ? null : sgMinutesOfDay(d) - CUTOFF_MIN;
}

/** "12 min before 08:30" / "17 min late" — the Command Center row text. */
export function cutoffLabel(departedAt: string | null | undefined): string | null {
  const diff = minutesFromCutoff(departedAt);
  if (diff === null) return null;
  if (diff < 0) return `${-diff} min before ${EARLY_JOB_CUTOFF}`;
  return diff === 0 ? `at ${EARLY_JOB_CUTOFF} — late` : `${diff} min late`;
}

/**
 * The instant a Depart counts at. A live tap uses the server clock (R2). A
 * queued offline tap replays later, so its recorded tap time is used when it
 * is in the past and less than 12 h old; anything else falls back to now.
 */
export function resolveDepartInstant(now: Date, tappedAt: string | null | undefined): Date {
  if (!tappedAt) return now;
  const tapped = new Date(tappedAt);
  if (Number.isNaN(tapped.getTime())) return now;
  const age = now.getTime() - tapped.getTime();
  if (age <= SKEW_MS || age > MAX_OFFLINE_AGE_MS) return now;
  return tapped;
}
