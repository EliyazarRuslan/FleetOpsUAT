// Early Job $25 — who may move the state, and where.
// Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md (States, R1, Q1)
import {
  EARLY_JOB_MIN_TIME,
  EARLY_JOB_TAG_LIMIT,
  type EarlyJobAction,
  type EarlyJobLog,
  type EarlyJobSource,
  type EarlyJobState,
} from './earlyStart';
import { departOutcome, parseJobTimeMinutes } from './earlyJobTime';

export interface AutoTagFacts {
  jobTime: string | null;
  timeSlot: string | null;
  status: string | null;
  earlyJob: boolean | null;
  source: EarlyJobSource | null;
  /** Any pair on the job has a Start stamp. */
  anyVisitStarted: boolean;
}

const CLOSED = new Set(['CANCELLED', 'FAILED', 'COMPLETED']);
/** A job in these states pays no Early Job $25, even after a visit started (R6). */
const VOIDED = new Set(['CANCELLED', 'FAILED']);
const upper = (v: string | null) => (v ?? '').trim().toUpperCase();
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

export interface EligibilityFacts {
  jobTime: string | null;
  timeSlot: string | null;
  status: string | null;
}

/** Why a job cannot carry the Early Job tag, or null when it can. One rule for auto-tag and re-tag. */
export function earlyJobIneligibleReason(f: EligibilityFacts): string | null {
  if (CLOSED.has(upper(f.status))) return 'Job is cancelled or closed';
  if (upper(f.timeSlot) === 'BREAKDOWN') return 'Recovery jobs cannot be tagged Early Job';
  if (!(f.jobTime ?? '').trim()) return 'Job Time is blank';
  const mins = parseJobTimeMinutes(f.jobTime);
  if (mins === null) return 'Job Time is not a valid time';
  if (mins < toMin(EARLY_JOB_MIN_TIME)) return `Job Time before ${EARLY_JOB_MIN_TIME}`;
  if (mins > toMin(EARLY_JOB_TAG_LIMIT)) return `Job Time after ${EARLY_JOB_TAG_LIMIT}`;
  return null;
}

/**
 * Auto-tag on save (R1): tag while Job Time is 06:00-09:15, untag when it
 * moves out of range or the job closes — only while no visit has started,
 * except a cancelled/failed job, which loses the tag at any time (R6). Never
 * overrides Traffic's explicit untag. The recovery lane is never tagged.
 */
export function autoTagDecision(f: AutoTagFacts): 'TAG' | 'UNTAG' | null {
  if (f.earlyJob === true && VOIDED.has(upper(f.status))) return 'UNTAG';
  if (f.anyVisitStarted) return null;
  if (f.earlyJob === false && f.source === 'TRAFFIC') return null;
  const eligible = earlyJobIneligibleReason(f) === null;
  if (eligible && f.earlyJob !== true) return 'TAG';
  if (!eligible && f.earlyJob === true) return 'UNTAG';
  return null;
}

export interface TransitionFacts {
  /** Depart on the early visit (ISO), if any. */
  departedAt: string | null;
  /** Start on the early visit (ISO), if any. */
  startedAt: string | null;
  jobDate: string;
  /** For re-tag eligibility (same rule as auto-tag). */
  jobTime: string | null;
  timeSlot: string | null;
  status: string | null;
}

export type Transition =
  | { ok: true; to: EarlyJobState; log: EarlyJobLog }
  | { ok: false; error: string };

const LOG_FOR: Record<Exclude<EarlyJobState, 'UNTAGGED'>, EarlyJobLog> = {
  SCHEDULED: 'TAGGED', ON_TIME: 'ON_TIME', LATE: 'LATE', RESTORED: 'RESTORED',
};

/** Where a re-tag lands: back to SCHEDULED, or straight to what the visit already did. */
function retagTarget(f: TransitionFacts): Exclude<EarlyJobState, 'UNTAGGED'> {
  const departed = f.departedAt ? new Date(f.departedAt) : null;
  if (departed && !Number.isNaN(departed.getTime())) return departOutcome(departed, f.jobDate);
  return f.startedAt ? 'LATE' : 'SCHEDULED';
}

/** Traffic's three controls (D6). */
export function trafficTransition(from: EarlyJobState, action: EarlyJobAction, f: TransitionFacts): Transition {
  if (action === 'UNTAG') {
    return from === 'UNTAGGED'
      ? { ok: false, error: 'This job is not tagged Early Job' }
      : { ok: true, to: 'UNTAGGED', log: 'UNTAGGED' };
  }
  if (action === 'RESTORE') {
    return from === 'LATE'
      ? { ok: true, to: 'RESTORED', log: 'RESTORED' }
      : { ok: false, error: 'Only a held (late) Early Job can be restored' };
  }
  if (from !== 'UNTAGGED') return { ok: false, error: 'This job is already tagged Early Job' };
  const reason = earlyJobIneligibleReason(f);
  if (reason) return { ok: false, error: reason };
  const to = retagTarget(f);
  return { ok: true, to, log: LOG_FOR[to] };
}

/** Restore, and untag after a Depart outcome, need a reason; office planning edits do not. */
export function reasonRequired(from: EarlyJobState, action: EarlyJobAction): boolean {
  if (action === 'RESTORE') return true;
  return action === 'UNTAG' && from !== 'SCHEDULED' && from !== 'UNTAGGED';
}

/**
 * The visit the $25 rides on (Q1): the job's first CCR visit. On a recovery
 * job (BREAKDOWN lane or CRSR ref) the first visit is the SRT's, so the next
 * one counts.
 */
export function earlyVisitSeq(
  pairs: readonly { seq: number; workshop: string; scope: string }[],
  jobRef: string | null,
  timeSlot: string | null,
): number | null {
  const seqs = pairs
    .filter((p) => p.workshop.trim() || p.scope.trim())
    .map((p) => p.seq)
    .sort((a, b) => a - b);
  const recovery = upper(timeSlot) === 'BREAKDOWN' || upper(jobRef).startsWith('CRSR');
  return (recovery ? seqs[1] : seqs[0]) ?? null;
}
