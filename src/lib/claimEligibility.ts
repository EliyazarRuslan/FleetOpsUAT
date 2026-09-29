// Additional Major Job Claim eligibility ($12 / $25 / $40) — shared by the
// mobile form, the report submit, the failed-visit auto claim and the runner
// link. Spec: docs/superpowers/specs/2026-09-29-claim-tier-eligibility-design.md
//
// A tier needs BOTH: the visit is the CCR's 5th+ visit of the SGT day, AND its
// Start was before 09:00 or from 16:30 SGT. Outcome picks the one tier:
// failed → $12; full → $25 on the 5th visit, $40 from the 6th.
import { sgMinutesOfDay } from './sgTime';

export type ClaimTier = 'claim12' | 'claim25' | 'claim40';
export type VisitOutcome = 'COMPLETED' | 'FAILED';

export const MIN_VISIT_ORDINAL = 5;
const OFF_HOURS_BEFORE_MIN = 9 * 60; // < 09:00
const OFF_HOURS_FROM_MIN = 16 * 60 + 30; // ≥ 16:30

export const TIER_AMOUNTS: Record<ClaimTier, number> = { claim12: 12, claim25: 25, claim40: 40 };

export interface VisitFacts {
  /** 1-based position among the CCR's completed/failed visits of the day. */
  ordinal: number;
  /** The visit's CCR Start (ISO); null when never started. */
  startedAt: string | null;
  outcome: VisitOutcome;
}

function startDate(startedAt: string | null): Date | null {
  if (!startedAt) return null;
  const d = new Date(startedAt);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Start before 09:00 or from 16:30, Singapore wall clock. */
export function isOffHoursStart(startedAt: string | null): boolean {
  const d = startDate(startedAt);
  if (!d) return false;
  const mins = sgMinutesOfDay(d);
  return mins < OFF_HOURS_BEFORE_MIN || mins >= OFF_HOURS_FROM_MIN;
}

/** The single tier this visit may claim, or null. */
export function allowedTier(v: VisitFacts): ClaimTier | null {
  if (v.ordinal < MIN_VISIT_ORDINAL || !isOffHoursStart(v.startedAt)) return null;
  if (v.outcome === 'FAILED') return 'claim12';
  return v.ordinal === MIN_VISIT_ORDINAL ? 'claim25' : 'claim40';
}

/**
 * Server-side enforcement of a requested tier: keep it when allowed, lower it
 * to the allowed tier when that is cheaper, otherwise drop it. Never raises a
 * claim above what the CCR asked for.
 */
export function enforceTier(
  requested: ClaimTier | null,
  allowed: ClaimTier | null,
): { tier: ClaimTier | null; adjusted: boolean } {
  if (!requested) return { tier: null, adjusted: false };
  if (requested === allowed) return { tier: requested, adjusted: false };
  if (allowed && TIER_AMOUNTS[allowed] < TIER_AMOUNTS[requested]) return { tier: allowed, adjusted: true };
  return { tier: null, adjusted: true };
}

const hhmm = (d: Date) =>
  d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore' });

/** Plain-language reason no tier is allowed; null when one is. */
export function ineligibleReason(v: VisitFacts): string | null {
  if (v.ordinal < MIN_VISIT_ORDINAL) {
    return `Unlocks from your ${MIN_VISIT_ORDINAL}th visit of the day — this is visit ${v.ordinal}.`;
  }
  const d = startDate(v.startedAt);
  if (!d) return 'Unlocks only for a visit started before 09:00 or from 16:30 — this visit has no Start time.';
  if (!isOffHoursStart(v.startedAt)) {
    return `Unlocks only for a visit started before 09:00 or from 16:30 — this one started ${hhmm(d)}.`;
  }
  return null;
}
