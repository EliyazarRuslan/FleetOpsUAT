import type { ReplacementReasonCode } from './replacementReasons';

/**
 * Shape of a replacement chain as it travels from the server helper
 * (src/server/replacements/chain.ts) to the UI. Kept in lib/ — free of any db
 * import — so client components can type the API response without dragging the
 * connection pool into the browser bundle.
 */

/** One recorded hop in a root's cover history, oldest first. */
export interface ChainHop {
  eventId: number;
  coveringVehicle: string;
  /** The cover this hop took over from — null on the first assignment. */
  replacedVehicle: string | null;
  assignedAt: string | null;
  releasedAt: string | null;
  /** Whole days covered; counts to now while still active. Null without a start. */
  days: number | null;
  isActive: boolean;
  /** Raw stored value — see replacementReasons.ts for the encoding. */
  reason: string | null;
  reasonCode: ReplacementReasonCode | null;
  reasonNote: string | null;
  reasonLabel: string;
  source: string | null;
  breakdownCaseId: string | null;
}

export interface ChainSummary {
  rootVehicle: string;
  hopCount: number;
  hops: ChainHop[];
  /** Sum of every hop's days — how long the contract vehicle has been off-road. */
  totalDaysCovered: number;
  currentCover: string | null;
}

/** Longest plate fc_replacement_events.root_vehicle can hold. */
const MAX_PLATE_LEN = 20;

/**
 * Uppercase, trim and dedupe a list of root plates in one pass — the single
 * normalisation used by the API boundary, the batched query and the client
 * lookup, so a chip always finds its chain regardless of how the plate was
 * cased in the source table.
 */
export function normalizeRootPlates(values: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const plate = value.trim().toUpperCase();
    if (plate.length > 0 && plate.length <= MAX_PLATE_LEN) seen.add(plate);
  }
  return [...seen];
}

const ORDINAL_SUFFIXES = ['th', 'st', 'nd', 'rd'] as const;

/** 1 → "1st", 2 → "2nd", 3 → "3rd", 11 → "11th". */
export function ordinal(n: number): string {
  const remainder = n % 100;
  const suffix =
    remainder >= 11 && remainder <= 13 ? 'th' : (ORDINAL_SUFFIXES[n % 10] ?? 'th');
  return `${n}${suffix}`;
}

/**
 * Chip text for a row that already shows a replacement. Null for a first
 * assignment (and for an empty chain) — a single hop is the normal case and
 * badging it would be noise.
 */
export function chainChipLabel(summary: ChainSummary | undefined): string | null {
  if (!summary || summary.hopCount < 2) return null;
  return `${ordinal(summary.hopCount)} replacement`;
}
