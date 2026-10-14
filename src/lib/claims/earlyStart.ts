// Early-start $25 — Traffic-authorized major-job claim for a CCR visit started
// before 08:30 SGT. Separate from the automatic $12/$25/$40 rule
// (src/lib/claimEligibility.ts), which is unchanged: nothing here pays
// automatically; Traffic authorizes each visit in the Command Center.
// v1 spec: docs/superpowers/specs/2026-10-13-early-start-authorization-design.md
// SUPERSEDED by Early Job $25 (below): docs/superpowers/specs/2026-10-14-early-job-depart-design.md
import { sgMinutesOfDay } from '@/lib/sgTime';

export const EARLY_START_CUTOFF = '08:30';
const CUTOFF_MIN = 8 * 60 + 30;

/** Tier token the authorized visit's report carries ($25 = major_tier_2). */
export const EARLY_START_TIER = '25';
export const EARLY_START_AMOUNT = 25;

export type EarlyStartDecision = 'AUTHORIZED' | 'DECLINED';
export type EarlyStartState = 'PENDING' | EarlyStartDecision;

/** $12 / $25 / $40 — the tiers the automatic rule governs ($32 SRT is not). */
const GOVERNED = new Set(['12', '25', '40']);

function startMinutes(startedAt: string | null | undefined): number | null {
  if (!startedAt) return null;
  const d = new Date(startedAt);
  return Number.isNaN(d.getTime()) ? null : sgMinutesOfDay(d);
}

/** Start strictly before 08:30, Singapore wall clock. */
export function startedBeforeCutoff(startedAt: string | null | undefined): boolean {
  const mins = startMinutes(startedAt);
  return mins !== null && mins < CUTOFF_MIN;
}

/** Minutes between Start and 08:30 (0 when not early) — "38 min early". */
export function minutesBeforeCutoff(startedAt: string | null | undefined): number {
  const mins = startMinutes(startedAt);
  return mins === null ? 0 : Math.max(0, CUTOFF_MIN - mins);
}

const tokens = (csv: string | null | undefined): string[] =>
  (csv ?? '').split(',').map((t) => t.trim()).filter(Boolean);

export const hasGovernedTier = (csv: string | null | undefined): boolean =>
  tokens(csv).some((t) => GOVERNED.has(t));

/** Report tier CSV with the early-start $25 added (an SRT $32 token is kept). */
export function withEarlyStartTier(csv: string | null | undefined): string {
  return [...tokens(csv), EARLY_START_TIER].join(',');
}

/** Report tier CSV with one early-start $25 removed; null when nothing is left. */
export function withoutEarlyStartTier(csv: string | null | undefined): string | null {
  const list = tokens(csv);
  const i = list.indexOf(EARLY_START_TIER);
  const rest = i === -1 ? list : [...list.slice(0, i), ...list.slice(i + 1)];
  return rest.length ? rest.join(',') : null;
}

export interface EarlyStartVisit {
  jobRef: string | null;
  timeSlot: string | null;
  /** Pair seq of this visit; null on legacy reports. */
  visitSeq: number | null;
  /** Lowest pair seq on the job — the original (recovery) visit of a recovery job. */
  firstSeq: number | null;
  startedAt: string | null;
  /** The visit's effective report tier CSV. */
  reportTier: string | null;
  /** Latest Traffic decision on this visit, if any. */
  decision: EarlyStartDecision | null;
}

export type EarlyStartClass =
  | { candidate: true; state: EarlyStartState }
  | { candidate: false; reason: 'not-early' | 'srt-visit' | 'paid-by-rule' };

/** BREAKDOWN lane or CRSR ref, original visit = the SRT's recovery work. */
function isSrtVisit(v: EarlyStartVisit): boolean {
  const recoveryJob =
    String(v.timeSlot ?? '').toUpperCase() === 'BREAKDOWN' ||
    String(v.jobRef ?? '').trim().toUpperCase().startsWith('CRSR');
  return recoveryJob && (v.visitSeq === null || v.firstSeq === null || v.visitSeq <= v.firstSeq);
}

/**
 * Whether a filed visit belongs on the Early Starts list, and its state.
 * CCR visits only; a visit whose report already carries a governed tier
 * that Traffic did not authorize was paid by the automatic rule — never
 * double-pay.
 */
export function classifyEarlyStart(v: EarlyStartVisit): EarlyStartClass {
  if (!startedBeforeCutoff(v.startedAt)) return { candidate: false, reason: 'not-early' };
  if (isSrtVisit(v)) return { candidate: false, reason: 'srt-visit' };
  if (v.decision === 'AUTHORIZED') return { candidate: true, state: 'AUTHORIZED' };
  if (hasGovernedTier(v.reportTier)) return { candidate: false, reason: 'paid-by-rule' };
  return { candidate: true, state: v.decision ?? 'PENDING' };
}

// ── Early Job $25 (spec 2026-10-14) ─────────────────────────────────────────
// The office's jobs with Job Time up to 09:15 are tagged Early Job; the CCR
// earns the $25 by tapping Depart before 08:30 SGT. The tag is
// fc_detailing_jobs.early_job; the state is the latest fc_early_start_decisions
// row. Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md

/** Earliest Job Time that is auto-tagged; earlier values (01:30, 03:00) are placeholders. */
export const EARLY_JOB_MIN_TIME = '06:00';
/** Latest Job Time a job can carry and still be tagged (D2). */
export const EARLY_JOB_TAG_LIMIT = '09:15';
/** Depart opens at this SGT time on the job's day (D4). */
export const EARLY_JOB_DEPART_OPENS = '07:00';
/** Depart strictly before this SGT time is on time (D5). */
export const EARLY_JOB_CUTOFF = '08:30';
/** Tier token the report carries ($25 = major_tier_2). */
export const EARLY_JOB_TIER = '25';
export const EARLY_JOB_AMOUNT = 25;
/** Note prefix on a LATE row written because the CCR already had the day's $25 (R4). */
export const CAP_NOTE_PREFIX = 'Cap reached';

export type EarlyJobState = 'SCHEDULED' | 'ON_TIME' | 'LATE' | 'RESTORED' | 'UNTAGGED';
/** fc_early_start_decisions.decision values written by the Early Job flow. */
export type EarlyJobLog = 'TAGGED' | 'UNTAGGED' | 'ON_TIME' | 'LATE' | 'RESTORED';
export const EARLY_JOB_LOGS: readonly EarlyJobLog[] = ['TAGGED', 'UNTAGGED', 'ON_TIME', 'LATE', 'RESTORED'];
export type EarlyJobSource = 'AUTO' | 'TRAFFIC';
export type EarlyJobAction = 'UNTAG' | 'RESTORE' | 'RETAG';

/** What the mobile form shows about the caller's visit on a job. */
export interface EarlyJobView {
  /** UNTAGGED when the job is not an Early Job or this visit is not the one the $25 rides on. */
  state: EarlyJobState;
  /** The caller's Depart on this visit (ISO), if any. */
  departedAt: string | null;
  cutoff: string;
  opensAt: string;
  amount: number;
  /** LATE because the CCR already had the day's early $25 (R4). */
  capReached: boolean;
}

export const isEarlyJobLog = (v: unknown): v is EarlyJobLog =>
  typeof v === 'string' && (EARLY_JOB_LOGS as readonly string[]).includes(v);

/** The job's state: the tag bit gates it, the latest outcome row refines it. */
export function earlyJobState(tagged: boolean | null, latest: EarlyJobLog | null): EarlyJobState {
  if (tagged !== true) return 'UNTAGGED';
  if (latest === 'ON_TIME' || latest === 'LATE' || latest === 'RESTORED') return latest;
  return 'SCHEDULED';
}

/** States in which the report keeps the $25. */
export const earlyJobPays = (state: EarlyJobState): boolean => state === 'ON_TIME' || state === 'RESTORED';

/** States in which mobile shows the $25 ticked and not editable (D7). */
export const earlyJobLocksTier = (state: EarlyJobState): boolean =>
  state === 'SCHEDULED' || earlyJobPays(state);
