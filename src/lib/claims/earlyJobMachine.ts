// Early Job $25 — who may move the state, and where.
// Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md (States, R1, Q1)
import {
  EARLY_JOB_TAG_LIMIT,
  type EarlyJobAction,
  type EarlyJobLog,
  type EarlyJobSource,
  type EarlyJobState,
} from './earlyStart';
import { departOutcome, isTaggableJobTime } from './earlyJobTime';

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
const upper = (v: string | null) => (v ?? '').trim().toUpperCase();

/**
 * Auto-tag on save (R1): tag while Job Time ≤ 09:15, untag when it moves
 * later or the job closes — only while no visit has started, and never over
 * Traffic's explicit untag. The recovery lane is SRT work and never tagged.
 */
export function autoTagDecision(f: AutoTagFacts): 'TAG' | 'UNTAG' | null {
  if (f.anyVisitStarted) return null;
  if (f.earlyJob === false && f.source === 'TRAFFIC') return null;
  const eligible = isTaggableJobTime(f.jobTime)
    && upper(f.timeSlot) !== 'BREAKDOWN'
    && !CLOSED.has(upper(f.status));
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
  /** Job Time ≤ 09:15. */
  taggable: boolean;
}

export type Transition =
  | { ok: true; to: EarlyJobState; log: EarlyJobLog }
  | { ok: false; error: string };

const LOG_FOR: Record<Exclude<EarlyJobState, 'UNTAGGED'>, EarlyJobLog> = {
  SCHEDULED: 'TAGGED', ON_TIME: 'ON_TIME', LATE: 'LATE', RESTORED: 'RESTORED',
};

/** Where a re-tag lands: back to SCHEDULED, or straight to what the visit already did. */
function retagTarget(f: TransitionFacts): Exclude<EarlyJobState, 'UNTAGGED'> {
  if (f.departedAt) return departOutcome(new Date(f.departedAt), f.jobDate);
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
  if (!f.taggable) return { ok: false, error: `Only jobs with Job Time up to ${EARLY_JOB_TAG_LIMIT} can be tagged Early Job` };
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
