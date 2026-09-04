// Replacement-decision gate on CCR/SRT assignment.
//
// Business rule: once the CCE answers YES to "does this job need a replacement
// vehicle?" (`replacement_decision = 'NEEDED'`), no CCR/SRT may be put on the
// job until CCE/Traffic has actually assigned the replacement plate. Answering
// NO ('NONE') leaves assignment unrestricted.
//
// Assigning a replacement clears the decision back to NULL and fills
// `replacement_vehicle` (see /api/vehicle-availability/assign-replacement and
// /api/fleet/replacements), so in practice 'NEEDED' on its own IS the
// "decided yes, still waiting for a plate" state. The plate is checked anyway
// so a row that ever holds both never blocks.

/** Tooltip on the disabled CCR control when the plate is still missing. */
export const REPLACEMENT_REQUIRED_MESSAGE = 'Assign a replacement vehicle first';

/** 409 body when a write tries to attach a CCR before the plate exists. */
export const REPLACEMENT_REQUIRED_ERROR =
  'Assign a replacement vehicle first — this job is marked as needing one, so a CCR/SRT cannot be assigned yet.';

/** Pre-existing gate: nothing can be dispatched before the Yes/No is answered. */
const DECIDE_FIRST_MESSAGE =
  'Decide Replacement Yes/No first — CCR assignment unlocks after the decision';

/** True when the job is waiting on a replacement plate that hasn't landed. */
export function needsReplacementBeforeCcr(
  replacementDecision: string | null | undefined,
  replacementVehicle: string | null | undefined,
): boolean {
  if ((replacementVehicle ?? '').trim() !== '') return false;
  return (replacementDecision ?? '').trim().toUpperCase() === 'NEEDED';
}

/**
 * SLA "no replacement" owed: only when someone marked replacement needed
 * and a plate still isn't on the job. Undecided / NONE never alerts.
 * Standalone breakdowns (no Command Center job) use the field report flag.
 */
export function slaReplacementOwed(args: {
  hasSourceJob: boolean;
  replacementDecision: string | null | undefined;
  replacementVehicle: string | null | undefined;
  reportSaysNeeded: boolean;
}): boolean {
  if (args.hasSourceJob) {
    return needsReplacementBeforeCcr(args.replacementDecision, args.replacementVehicle);
  }
  return args.reportSaysNeeded;
}

/**
 * Why the CCR assign control is disabled, or null when it is usable.
 * Undecided keeps its existing "decide first" block; NO is unrestricted.
 */
export function ccrAssignBlockReason(
  replacementDecision: string | null | undefined,
  replacementVehicle: string | null | undefined,
): string | null {
  if (needsReplacementBeforeCcr(replacementDecision, replacementVehicle)) {
    return REPLACEMENT_REQUIRED_MESSAGE;
  }
  const decision = (replacementDecision ?? '').trim().toUpperCase();
  if (decision === 'NONE' || (replacementVehicle ?? '').trim() !== '') return null;
  return DECIDE_FIRST_MESSAGE;
}

/** The slice of a workshop pair this gate reads. */
export interface CcrPairLike {
  seq?: number;
  workshop?: string;
  scope?: string;
  ccr?: string;
}

/**
 * Pair identity across a write. The persisted visit number is the only stable
 * key — the assign write-back moves the dispatched pair to the front of the
 * array, so array position identifies nothing. Legacy pairs without a `seq`
 * fall back to their workshop/scope text.
 */
function pairKey(p: CcrPairLike): string {
  if (Number.isInteger(p.seq) && (p.seq as number) > 0) return `#${p.seq}`;
  return `${(p.workshop ?? '').trim().toLowerCase()}|${(p.scope ?? '').trim().toLowerCase()}`;
}

/**
 * Does this write put a CCR on a visit that had none?
 *
 * Only a first assignment counts. A pair that already carries a CCR is left
 * alone deliberately: the board resolves `ccr` to the assignee's CURRENT
 * display name on read, so a rename in Settings makes every subsequent text
 * edit look like a reassignment. Re-dispatch runs through /api/runner/link,
 * which carries its own copy of this guard.
 */
export function addsCcrAssignment(
  stored: readonly CcrPairLike[],
  incoming: readonly CcrPairLike[],
): boolean {
  const before = new Map<string, string>();
  for (const p of stored) before.set(pairKey(p), (p.ccr ?? '').trim());
  return incoming.some((p) => {
    if (!(p.ccr ?? '').trim()) return false;
    return (before.get(pairKey(p)) ?? '') === '';
  });
}
