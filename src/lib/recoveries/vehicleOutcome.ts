// Recovery Form "Where is the customer's vehicle now?" — the outcome the SRT
// picks on submit, shared by the mobile form, the History timeline, Recovery
// Completed and its export so the three answers read the same everywhere.
//
// Storage: one fc_detailing_job_actions row per submit (no migration — the
// action kind encodes the outcome, `detail` holds the workshop or vendor).

export type VehicleOutcomeCode = 'RETURNED' | 'WORKSHOP' | 'OUTSOURCED';

export const OUTCOME_COPY: Record<VehicleOutcomeCode, { title: string; hint: string }> = {
  RETURNED: { title: 'Fixed on site', hint: 'Customer keeps their vehicle' },
  WORKSHOP: { title: 'Sent to workshop', hint: 'Towed or driven in for repair' },
  OUTSOURCED: { title: 'Outsourced', hint: 'External vendor took the recovery over' },
};

const ACTION_BY_OUTCOME = {
  RETURNED: 'RECOVERY_OUTCOME_FIXED',
  WORKSHOP: 'RECOVERY_OUTCOME_WORKSHOP',
  OUTSOURCED: 'RECOVERY_OUTCOME_OUTSOURCED',
} as const satisfies Record<VehicleOutcomeCode, string>;

export type VehicleOutcomeAction = (typeof ACTION_BY_OUTCOME)[VehicleOutcomeCode];

/** Every outcome action kind — for SQL IN lists (fixed literals, never user input). */
export const OUTCOME_ACTIONS: readonly VehicleOutcomeAction[] = Object.values(ACTION_BY_OUTCOME);

export const outcomeAction = (outcome: VehicleOutcomeCode): VehicleOutcomeAction => ACTION_BY_OUTCOME[outcome];

export function outcomeFromAction(action: string | null | undefined): VehicleOutcomeCode | null {
  const hit = (Object.entries(ACTION_BY_OUTCOME) as [VehicleOutcomeCode, string][]).find(([, a]) => a === action);
  return hit ? hit[0] : null;
}

/** "Sent to workshop · Ah Seng Motor" — title plus destination when there is one. */
export function outcomeSummary(outcome: VehicleOutcomeCode, destination: string | null | undefined): string {
  const where = destination?.trim();
  return where ? `${OUTCOME_COPY[outcome].title} · ${where}` : OUTCOME_COPY[outcome].title;
}

export interface ResolvedOutcome {
  outcome: VehicleOutcomeCode;
  /** Workshop (WORKSHOP) or vendor (OUTSOURCED); null when fixed on site. */
  destination: string | null;
  /** True when read off the case (pre-2026-10-13 jobs) rather than recorded by the SRT. */
  inferred: boolean;
}

/**
 * The outcome to show for a job: the SRT's recorded pick, else — for jobs
 * filed before outcomes were recorded — Outsourced when the case carries a
 * tow vendor. Nothing else can be inferred safely: a planned workshop name
 * does not prove the vehicle went there.
 */
export function resolveVehicleOutcome(i: {
  action: string | null | undefined;
  destination: string | null | undefined;
  towVendor: string | null | undefined;
}): ResolvedOutcome | null {
  const recorded = outcomeFromAction(i.action);
  if (recorded) {
    return { outcome: recorded, destination: i.destination?.trim() || null, inferred: false };
  }
  const vendor = i.towVendor?.trim();
  return vendor ? { outcome: 'OUTSOURCED', destination: vendor, inferred: true } : null;
}
