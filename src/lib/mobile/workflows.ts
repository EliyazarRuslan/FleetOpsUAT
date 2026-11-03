/**
 * Workflow definitions for the mobile VisitProgress indicator.
 *
 * Each builder describes ONE real flow the app already supports, with steps
 * and the current position derived only from existing server/card state.
 * There is deliberately no universal stepper: a breakdown report, a recovery,
 * a detailing visit and a rental leg each keep their own sequence.
 */
import type { DetailingCard, MobileWorkshopPair } from './types';
import {
  isCloseRentalScopePair,
  isOpenCloseRentalScopePair,
  isOpenRentalScopePair,
} from '@/lib/openRental';

export interface WorkflowStep {
  id: string;
  label: string;
}

export interface Workflow {
  /** Accessible name, e.g. "Recovery progress". */
  name: string;
  steps: readonly WorkflowStep[];
  /** Index of the step the user is on now (0-based, clamped to the steps). */
  currentIndex: number;
  /** Every step is done — no step is "current". */
  complete: boolean;
}

/** Build a workflow from its steps and how many leading steps are done. */
export function buildWorkflow(name: string, steps: readonly WorkflowStep[], doneCount: number): Workflow {
  const done = Math.max(0, Math.min(doneCount, steps.length));
  return {
    name,
    steps,
    currentIndex: Math.min(done, steps.length - 1),
    complete: done >= steps.length,
  };
}

/** "Step 2 of 3: On site" / "All 3 steps done" — the visible text summary. */
export function progressSummary(wf: Workflow): string {
  if (wf.complete) return `All ${wf.steps.length} steps done`;
  return `Step ${wf.currentIndex + 1} of ${wf.steps.length}: ${wf.steps[wf.currentIndex]?.label ?? ''}`;
}

// ── Recovery (SRT field lifecycle) ───────────────────────────────────────────

const RECOVERY_STEPS: readonly WorkflowStep[] = [
  { id: 'DISPATCHED', label: 'Dispatched' },
  { id: 'ONSITE', label: 'On site' },
  { id: 'RECOVERED', label: 'Recovered' },
];

/**
 * DISPATCHED → ONSITE → RECOVERED, from `recoveryStatus`. Unknown/null reads
 * as Dispatched (same default as the previous card stepper). CANCELLED has
 * no progress to show — returns null.
 */
export function recoveryWorkflow(recoveryStatus: string | null | undefined): Workflow | null {
  const status = (recoveryStatus ?? 'DISPATCHED').toUpperCase();
  if (status === 'CANCELLED') return null;
  const idx = Math.max(0, RECOVERY_STEPS.findIndex((s) => s.id === status));
  // RECOVERED is the last step and is reached, so the flow is complete.
  const doneCount = status === 'RECOVERED' ? RECOVERY_STEPS.length : idx;
  return buildWorkflow('Recovery progress', RECOVERY_STEPS, doneCount);
}

// ── Breakdown report (SRT form behind the check-in gate) ─────────────────────

const BREAKDOWN_STEPS: readonly WorkflowStep[] = [
  { id: 'check-in', label: 'Check in' },
  { id: 'report', label: 'Fill report' },
  { id: 'submitted', label: 'Submitted' },
];

/** Check in → fill report → submitted (server received, not queued). */
export function breakdownWorkflow(f: { checkedIn: boolean; submitted: boolean }): Workflow {
  const doneCount = f.submitted ? 3 : f.checkedIn ? 1 : 0;
  return buildWorkflow('Breakdown report progress', BREAKDOWN_STEPS, doneCount);
}

// ── Detailing visits (workshop scope pairs) ──────────────────────────────────

export type DetailingVisitKind = 'collection' | 'ready-return' | 'open-rental' | 'close-rental' | 'recovery';

export interface VisitMilestones {
  started: boolean;
  collected: boolean;
  returned: boolean;
  delivered: boolean;
}

const VISIT_STEPS: Readonly<Record<DetailingVisitKind, readonly WorkflowStep[]>> = {
  // Outbound leg: start, collect the vehicle, mark this visit done. Submit
  // stays with the return leg (locked while any pair is outstanding).
  collection: [
    { id: 'start', label: 'Start' },
    { id: 'collect', label: 'Collect' },
    { id: 'visit-done', label: 'Mark visit done' },
  ],
  // Ready To Return: start, collect back, return to the customer, file the report.
  'ready-return': [
    { id: 'start', label: 'Start' },
    { id: 'collect', label: 'Collect' },
    { id: 'return', label: 'Return' },
    { id: 'report', label: 'Submit report' },
  ],
  // Open Rental (and Open-Close): Delivered completes the visit.
  'open-rental': [
    { id: 'start', label: 'Start' },
    { id: 'deliver', label: 'Deliver' },
  ],
  // Close Rental: receiving the vehicle back IS the job.
  'close-rental': [
    { id: 'start', label: 'Start' },
    { id: 'collect', label: 'Collect' },
  ],
  // Recovery visit on the Recovery Form (original scope / return leg): the
  // SRT starts, fills the form, then submits the report.
  recovery: [
    { id: 'start', label: 'Start' },
    { id: 'report', label: 'Fill Recovery Form' },
    { id: 'submit', label: 'Submit report' },
  ],
};

function visitDoneCount(kind: DetailingVisitKind, m: VisitMilestones): number {
  switch (kind) {
    case 'collection':
      return m.collected ? 2 : m.started ? 1 : 0;
    case 'ready-return':
      return m.returned ? 3 : m.collected ? 2 : m.started ? 1 : 0;
    case 'open-rental':
      return m.delivered ? 2 : m.started ? 1 : 0;
    case 'close-rental':
      return m.collected ? 2 : m.started ? 1 : 0;
    case 'recovery':
      return m.started ? 1 : 0;
  }
}

export function detailingVisitWorkflow(kind: DetailingVisitKind, m: VisitMilestones): Workflow {
  return buildWorkflow('Visit progress', VISIT_STEPS[kind], visitDoneCount(kind, m));
}

/** The caller's current visit: first pair that is theirs and still open. */
export function currentVisitPair(pairs: readonly MobileWorkshopPair[] | undefined): MobileWorkshopPair | null {
  return (pairs ?? []).find((p) => p.mine && !p.completed && !p.unsuccessful) ?? null;
}

/**
 * Which flow the card's current visit follows (open-close tested first — see
 * openRental.ts). `recoveryVisit` = the form already knows this visit is
 * recovery work (original scope / return leg on the recovery lane).
 */
export function detailingVisitKind(
  card: Pick<DetailingCard, 'status' | 'workshopPairs'>,
  recoveryVisit = false,
): DetailingVisitKind {
  const pair = currentVisitPair(card.workshopPairs);
  if (pair && (isOpenCloseRentalScopePair(pair) || isOpenRentalScopePair(pair))) return 'open-rental';
  if (pair && isCloseRentalScopePair(pair)) return 'close-rental';
  if (recoveryVisit) return 'recovery';
  if ((card.status ?? '').toUpperCase() === 'READY_RETURN') return 'ready-return';
  return 'collection';
}

/** Workflow for a detailing card's current visit, or null when the caller has no open visit. */
export function detailingCardWorkflow(
  card: Pick<
    DetailingCard,
    'status' | 'workshopPairs' | 'visitStarted' | 'visitCollected' | 'visitReturned' | 'visitDelivered'
  >,
  opts: { recoveryVisit?: boolean } = {},
): Workflow | null {
  if (card.visitStarted == null) return null;
  return detailingVisitWorkflow(detailingVisitKind(card, opts.recoveryVisit === true), {
    started: card.visitStarted === true,
    collected: card.visitCollected === true,
    returned: card.visitReturned === true,
    delivered: card.visitDelivered === true,
  });
}
