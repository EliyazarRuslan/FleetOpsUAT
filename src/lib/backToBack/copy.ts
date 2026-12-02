// Exact Back-To-Back copy (global constraints, 2026-12-02). Pure, client-safe.

/** The phone action on the Returning of Vehicle visit. En dash, as specified. */
export const BACK_TO_BACK_ACTION_LABEL = 'Replacement not available – Back-To-Back job';

/** Shown when no other leased car of the customer is eligible. */
export const BACK_TO_BACK_EMPTY_LIST = 'No vehicle available for Back-To-Back';

/** Shown offline: Back-To-Back needs the eligible list and a one-transaction confirm. */
export const BACK_TO_BACK_NEEDS_SIGNAL = 'Back-To-Back needs signal';

export interface ConfirmSentenceInput {
  /** R — customer car handed over. */
  customerVehicle: string;
  /** B — the other leased car collected. */
  actualVehicle: string;
  /** A — the replacement that stays. */
  plannedVehicle: string;
  company: string | null | undefined;
}

/** "You will hand over {R} and collect {B}. Replacement {A} stays with {Company} until rescheduled." */
export function backToBackConfirmSentence(i: ConfirmSentenceInput): string {
  const company = (i.company ?? '').trim() || 'the customer';
  return `You will hand over ${i.customerVehicle.trim()} and collect ${i.actualVehicle.trim()}. `
    + `Replacement ${i.plannedVehicle.trim()} stays with ${company} until rescheduled.`;
}
