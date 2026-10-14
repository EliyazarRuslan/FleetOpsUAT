// Early Job $25 — the office's jobs with Job Time up to 09:15 are tagged
// Early Job; the CCR earns the $25 by tapping Depart before 08:30 SGT. The tag
// is fc_detailing_jobs.early_job; the state is the latest
// fc_early_start_decisions row. Constants live here (R7); time rules in
// ./earlyJobTime, transitions in ./earlyJobMachine, tier CSV in ./earlyJobTier.
// Spec: docs/superpowers/specs/2026-10-14-early-job-depart-design.md
// (supersedes 2026-10-13-early-start-authorization-design.md)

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
