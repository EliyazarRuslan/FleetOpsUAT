// Early Job $25 — time rules on the Singapore wall clock.
// Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md (D2, D4, D5, R2)
import { sgDateString, sgMinutesOfDay } from '@/lib/sgTime';
import { EARLY_JOB_CUTOFF, EARLY_JOB_DEPART_OPENS, EARLY_JOB_MIN_TIME, EARLY_JOB_TAG_LIMIT } from './earlyStart';

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const MIN_TIME_MIN = toMinutes(EARLY_JOB_MIN_TIME);
const TAG_LIMIT_MIN = toMinutes(EARLY_JOB_TAG_LIMIT);
const OPENS_MIN = toMinutes(EARLY_JOB_DEPART_OPENS);
const CUTOFF_MIN = toMinutes(EARLY_JOB_CUTOFF);
/** A queued offline tap older than this is not trusted — the server clock is used. */
const MAX_OFFLINE_AGE_MS = 12 * 60 * 60 * 1000;
/** Phone/server clock skew tolerated; within it a tap counts as live. */
const SKEW_MS = 2 * 60 * 1000;

// hh:mm | hh.mm | hhmm / hmm | hh, then an optional am/pm/hrs suffix.
const TIME_RE = /^(?:(\d{1,2})[:.](\d{2})(?::\d{2})?|(\d{1,2})(\d{2})|(\d{1,2}))\s*(am|pm|hrs?|h)?/i;
/** What may follow a time: nothing, or the start of a range ("0930hrs - 1000hrs"). */
const TRAILING_OK_RE = /^\s*(?:[-–]|to\b)/i;

/**
 * Minutes since midnight for a Job Time. Same loose rules as the planner's
 * TimeCell: "09:15", "09:15:59", "0930hrs", "930hrs", "830am", "9.30am", "1:30pm".
 * A range reads its start ("0930-1000" is 09:30; "2-3pm" is 02:00, which the
 * 06:00 floor keeps untagged). Trailing text such as "3 pax" is unparseable.
 */
export function parseJobTimeMinutes(raw: string | null | undefined): number | null {
  const text = (raw ?? '').trim();
  const m = text.match(TIME_RE);
  if (!m) return null;
  const rest = text.slice(m[0].length);
  if (rest && !TRAILING_OK_RE.test(rest)) return null;
  const suffix = (m[6] ?? '').toLowerCase();
  let h = Number(m[1] ?? m[3] ?? m[5]);
  const min = Number(m[2] ?? m[4] ?? 0);
  if (suffix === 'pm' && h < 12) h += 12;
  if (suffix === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Why a Job Time cannot be tagged, or null when it is 06:00-09:15. The single range check. */
export function jobTimeProblem(raw: string | null | undefined): string | null {
  if (!(raw ?? '').trim()) return 'Job Time is blank';
  const mins = parseJobTimeMinutes(raw);
  if (mins === null) return 'Job Time is not a valid time';
  if (mins < MIN_TIME_MIN) return `Job Time before ${EARLY_JOB_MIN_TIME}`;
  if (mins > TAG_LIMIT_MIN) return `Job Time after ${EARLY_JOB_TAG_LIMIT}`;
  return null;
}

/** Job Time from 06:00 to 09:15 — the only jobs that can carry the Early Job tag. */
export const isTaggableJobTime = (raw: string | null | undefined): boolean => jobTimeProblem(raw) === null;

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

export interface DepartInstant {
  /** The server receive time — the only instant that settles ON_TIME vs LATE. */
  at: Date;
  /** A queued offline tap's phone time (past, <= 12 h old), for Traffic to see; never pays. */
  reportedAt: Date | null;
}

/**
 * The instant a Depart counts at (R2): always the server clock. A queued
 * offline tap replays later, so its recorded tap time is returned separately
 * as `reportedAt` when it is in the past and at most 12 h old; a live tap
 * (within clock skew), a future time or an unparsable one reports nothing.
 */
export function resolveDepartInstant(now: Date, tappedAt: string | null | undefined): DepartInstant {
  const tapped = tappedAt ? new Date(tappedAt) : null;
  if (!tapped || Number.isNaN(tapped.getTime())) return { at: now, reportedAt: null };
  const age = now.getTime() - tapped.getTime();
  return { at: now, reportedAt: age > SKEW_MS && age <= MAX_OFFLINE_AGE_MS ? tapped : null };
}
