// Early-start $25 — Traffic-authorized major-job claim for a CCR visit started
// before 08:30 SGT. Separate from the automatic $12/$25/$40 rule
// (src/lib/claimEligibility.ts), which is unchanged: nothing here pays
// automatically; Traffic authorizes each visit in the Command Center.
// Spec: docs/superpowers/specs/2026-10-13-early-start-authorization-design.md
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
