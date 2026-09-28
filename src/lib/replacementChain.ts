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

/** One root a cover vehicle is currently out for. */
export interface CoverLoadEntry {
  eventId: number;
  rootVehicle: string;
  assignedAt: string | null;
  /** Whole days on cover for this root, counted to now. */
  days: number | null;
}

/** Everything one cover vehicle is holding right now — the inverse of ChainSummary. */
export interface CoverLoad {
  coveringVehicle: string;
  roots: CoverLoadEntry[];
}

export const REPLACEMENT_INFO_PREFIX = 'Replacement for ';

/** Derived fc_vehicle_availability.replacement_info — `Replacement for A, B`; null when empty. */
export function deriveReplacementInfo(roots: readonly string[]): string | null {
  const plates = normalizeRootPlates(roots);
  return plates.length === 0 ? null : `${REPLACEMENT_INFO_PREFIX}${plates.join(', ')}`;
}

/** Inverse of deriveReplacementInfo. `Replacement for A, B` → ['A','B']; anything else → []. */
export function replacementInfoRoots(info: string | null | undefined): string[] {
  const match = /^replacement for\s+(.+)$/i.exec(info?.trim() ?? '');
  return match ? normalizeRootPlates(match[1].split(',')) : [];
}

/** "Covers 3" once a cover holds two or more roots; null otherwise (single cover is normal). */
export function coverLoadChipLabel(load: CoverLoad | undefined): string | null {
  if (!load || load.roots.length < 2) return null;
  return `Covers ${load.roots.length}`;
}
