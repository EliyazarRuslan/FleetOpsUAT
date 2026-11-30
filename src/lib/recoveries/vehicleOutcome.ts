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

/** What an Outsourced recovery was handed out for. */
export type OutsourceType = 'TYRE' | 'BATTERY' | 'TOWING';

export const OUTSOURCE_TYPES: readonly OutsourceType[] = ['TYRE', 'BATTERY', 'TOWING'];

export const OUTSOURCE_LABEL: Record<OutsourceType, string> = {
  TYRE: 'Tyre',
  BATTERY: 'Battery',
  TOWING: 'Towing',
};

const DETAIL_SEP = ' · ';

/**
 * The outcome `detail` of an Outsourced job: "Towing · ABC Towing" — the type
 * rides ahead of the vendor so no column is needed. Rows filed before the
 * type existed hold the vendor alone.
 */
export function outsourcedDetail(type: OutsourceType | null, vendor: string | null | undefined): string | null {
  const who = vendor?.trim() || null;
  if (!type) return who;
  return who ? `${OUTSOURCE_LABEL[type]}${DETAIL_SEP}${who}` : OUTSOURCE_LABEL[type];
}

/** Inverse of {@link outsourcedDetail}; an old vendor-only row reads as no type. */
export function parseOutsourcedDetail(detail: string | null | undefined): { type: OutsourceType | null; vendor: string | null } {
  const text = detail?.trim() || '';
  for (const type of OUTSOURCE_TYPES) {
    const label = OUTSOURCE_LABEL[type];
    if (text === label) return { type, vendor: null };
    if (text.startsWith(`${label}${DETAIL_SEP}`)) return { type, vendor: text.slice(label.length + DETAIL_SEP.length).trim() || null };
  }
  return { type: null, vendor: text || null };
}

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
  /** Tyre / Battery / Towing on an Outsourced job filed with a type; null otherwise. */
  outsourceType: OutsourceType | null;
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
    const destination = i.destination?.trim() || null;
    const outsourceType = recorded === 'OUTSOURCED' ? parseOutsourcedDetail(destination).type : null;
    return { outcome: recorded, destination, inferred: false, outsourceType };
  }
  const vendor = i.towVendor?.trim();
  return vendor ? { outcome: 'OUTSOURCED', destination: vendor, inferred: true, outsourceType: null } : null;
}
