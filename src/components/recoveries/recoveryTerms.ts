/**
 * The crew terms Recoveries and Recovery Completed use, defined once. Every
 * label and tooltip on both pages reads from here so the same word always
 * means the same thing.
 */
export type RecoveryTerm = 'SRT' | 'CCR' | 'RTR';

export const RECOVERY_TERMS: Record<RecoveryTerm, { label: string; definition: string }> = {
  SRT: {
    label: 'SRT',
    definition: 'SRT — the recovery crew member who attends the vehicle on site and holds the case',
  },
  CCR: {
    label: 'CCR',
    definition: 'CCR — the runner who drives a vehicle between the customer and the workshop',
  },
  RTR: {
    label: 'Ready to return',
    definition: 'RTR (ready to return) — repaired and waiting to go back to the customer',
  },
};

/** Tooltip text for a term. */
export function termDefinition(term: RecoveryTerm): string {
  return RECOVERY_TERMS[term].definition;
}
