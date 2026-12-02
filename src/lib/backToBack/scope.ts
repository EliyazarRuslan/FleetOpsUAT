// Who may do a Back-To-Back, from the phone card alone. Pure and server-importable:
// the phone hides the action with it and the API enforces it with it.
import { jobFormKind, jobHasReplacement } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { VehicleOutcomeCode } from '@/lib/recoveries/vehicleOutcome';
import { isReturnVehicleScope } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { jobFactsOf } from '@/app/m/(app)/assignments/detailing/_components/condition/jobFacts';
import { deriveVisitFlags } from '@/app/m/(app)/assignments/detailing/_lib/detailingFormFlags';

export const BACK_TO_BACK_REFUSALS = [
  'RENTAL_JOB',
  'BREAKDOWN_FORM_JOB',
  'NOT_READY_RETURN',
  'NO_OPEN_VISIT',
  'NOT_RETURN_VISIT',
  'NOT_COLLECTED',
  'ALREADY_RETURNED',
  'NO_REPLACEMENT',
  'REPLACEMENT_KEPT',
  'REPLACEMENT_ALREADY_RETURNED',
  'OPEN_BACK_TO_BACK',
] as const;
export type BackToBackRefusal = (typeof BACK_TO_BACK_REFUSALS)[number];

/** User-facing reason per refusal (plain, ≤ 20 words a sentence). */
export const BACK_TO_BACK_REFUSAL_MESSAGES: Readonly<Record<BackToBackRefusal, string>> = {
  RENTAL_JOB: 'Back-To-Back is not available on rental jobs.',
  BREAKDOWN_FORM_JOB: 'Back-To-Back is not available on a Service Breakdown Form job.',
  NOT_READY_RETURN: 'Back-To-Back is only for jobs that are Ready To Return.',
  NO_OPEN_VISIT: 'You have no open visit on this job.',
  NOT_RETURN_VISIT: 'Back-To-Back is only on the Returning of Vehicle visit.',
  NOT_COLLECTED: 'Collect the customer vehicle on this visit first.',
  ALREADY_RETURNED: 'The customer vehicle is already handed back on this visit.',
  NO_REPLACEMENT: 'This job has no replacement vehicle.',
  REPLACEMENT_KEPT: 'The replacement is already marked as staying with the customer.',
  REPLACEMENT_ALREADY_RETURNED: 'The replacement vehicle is already taken back.',
  OPEN_BACK_TO_BACK: 'This job already has an open Back-To-Back.',
};

export interface BackToBackScopeOptions {
  /** fc_back_to_back has an OPEN row this job started (source). A B job's own
   *  open row does not count: its return may become the next Back-To-Back (chain). */
  hasOpenBackToBack: boolean;
  /** The SRT's Vehicle outcome pick on a recovery job (Fixed on site / Outsourced = Service Breakdown Form). */
  vehicleOutcome?: VehicleOutcomeCode | null;
}

export interface BackToBackScopeResult {
  allowed: boolean;
  reason: BackToBackRefusal | null;
}

const refuse = (reason: BackToBackRefusal): BackToBackScopeResult => ({ allowed: false, reason });

/**
 * The scope rule (context 2026-12-02): a detailing or recovery job, Ready To
 * Return; the caller's open visit is "Returning of Vehicle", R Collected on it
 * and not yet Returned; the job has a replacement (jobHasReplacement: a plate
 * and a decision other than NONE, so a legacy null decision counts) not
 * declared kept and with no RETURN reading; no open Back-To-Back on the job.
 * Never a rental or Service Breakdown Form job.
 *
 * The card's replacement RETURN reading is job-level (`replacementReturnDone`,
 * any REPLACEMENT/RETURN row on the job) — the card cannot tell it per visit.
 */
export function backToBackScope(card: DetailingCard, opts: BackToBackScopeOptions): BackToBackScopeResult {
  const facts = jobFactsOf(card, opts.vehicleOutcome ?? null);
  const kind = jobFormKind(facts);
  if (kind === 'rental') return refuse('RENTAL_JOB');
  if (kind === 'breakdown') return refuse('BREAKDOWN_FORM_JOB');
  if (card.status !== 'READY_RETURN') return refuse('NOT_READY_RETURN');

  const visit = deriveVisitFlags(card.workshopPairs ?? [], []).currentVisitPair;
  if (!visit) return refuse('NO_OPEN_VISIT');
  if (!isReturnVehicleScope(visit.scope)) return refuse('NOT_RETURN_VISIT');
  if (!visit.collected) return refuse('NOT_COLLECTED');
  if (visit.returned) return refuse('ALREADY_RETURNED');

  if (!jobHasReplacement(facts)) return refuse('NO_REPLACEMENT');
  if (visit.replacementKept || card.replacementKeptThisVisit === true) return refuse('REPLACEMENT_KEPT');
  if (card.replacementReturnDone === true) return refuse('REPLACEMENT_ALREADY_RETURNED');
  if (opts.hasOpenBackToBack) return refuse('OPEN_BACK_TO_BACK');
  return { allowed: true, reason: null };
}
