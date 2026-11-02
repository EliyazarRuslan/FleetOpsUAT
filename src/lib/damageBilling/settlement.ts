// Settle rules shared by the server and the drawer (spec 2026-10-26 §7 Sign &
// send, Outcome, Vehicle status card; §8 PDF). Pure and client-safe.
import type { AssessmentStatus, LineKind } from './types';

/** Lines that mean the vehicle needs a workshop before it can go out again. */
export const BODYWORK_KINDS: ReadonlySet<LineKind> = new Set(['SCRATCH', 'DENT', 'PANEL_BEATING', 'WHOLE_CAR', 'WORKSHOP_QUOTE']);

export const VEHICLE_STATUS_CHOICES = ['Available', 'Pending Repair'] as const;
export type VehicleStatusChoice = (typeof VEHICLE_STATUS_CHOICES)[number];

/**
 * Available when nothing needs a workshop, else Pending Repair (spec §2
 * decision 4). A broad (coarse) mark with no panel yet is bodywork too.
 */
export function suggestedVehicleStatus(lines: readonly { kind: LineKind }[], coarseMarkIds: readonly string[] = []): VehicleStatusChoice {
  return coarseMarkIds.length > 0 || lines.some((l) => BODYWORK_KINDS.has(l.kind)) ? 'Pending Repair' : 'Available';
}

export const OUTCOMES = ['ACCEPTED', 'DISPUTED', 'WAIVED'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Outcomes that must carry the CCE's note (the dispute, or why it was waived). */
export const OUTCOME_NOTE_REQUIRED: ReadonlySet<Outcome> = new Set(['DISPUTED', 'WAIVED']);

/** Customer charge statuses the waive / dispute linkage acts on (mirrors /api/customer-charges/[id]/waive|dispute). */
export const CHARGE_WAIVABLE: readonly string[] = ['DRAFT', 'SENT', 'DISPUTED'];
export const CHARGE_DISPUTABLE: readonly string[] = ['SENT'];
/**
 * A DISPUTED settlement outcome also disputes a DRAFT charge (it must not stay
 * sendable) — the /customer-charges dispute route keeps CHARGE_DISPUTABLE.
 */
export const OUTCOME_DISPUTABLE: readonly string[] = ['DRAFT', 'SENT'];

/** Charge groups on the Settlement Statement and the drawer, in print order. */
export const CHARGE_GROUPS = [
  { title: 'Bodywork', kinds: ['SCRATCH', 'DENT', 'PANEL_BEATING', 'WHOLE_CAR', 'STICKER', 'WORKSHOP_QUOTE'] },
  { title: 'Fuel and charging', kinds: ['FUEL', 'FUEL_SURCHARGE', 'EV_CHARGE'] },
  { title: 'Mileage', kinds: ['MILEAGE'] },
  { title: 'Cleaning', kinds: ['CLEANING'] },
  { title: 'Keys and accessories', kinds: ['KEYS', 'ACCESSORY'] },
  { title: 'Other charges', kinds: ['WARNING_LIGHTS', 'MANUAL'] },
] as const satisfies readonly { title: string; kinds: readonly LineKind[] }[];

/** READY with a stored signature: the PDF exists and can be emailed. */
export const isSigned = (a: { status: AssessmentStatus; signedAt: string | null }): boolean =>
  a.status === 'READY' && a.signedAt !== null;

/** Statuses after the settlement went to the customer. */
export const SETTLED_STATUSES: ReadonlySet<AssessmentStatus> = new Set(['SENT', 'ACCEPTED', 'DISPUTED', 'WAIVED']);
