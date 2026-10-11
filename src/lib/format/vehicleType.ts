/**
 * Clean up the "Vehicles by type" breakdown for display.
 *
 * Source: GET /api/analytics → `vehiclesByType`, which is
 * `SELECT COALESCE(vehicle_type,'Unknown'), COUNT(*) FROM fc_fleet_listing GROUP BY vehicle_type`.
 * `fc_fleet_listing.vehicle_type` is written by three importers (Maximo
 * asset.assettype sync, the ops workbook "Vehicle Type" column, and the fuzzy
 * fleet upload), so it carries spreadsheet errors ('#N/A') and, from shifted
 * sheet cells, the odd salesperson username (e.g. 'JACKSONTAYJK').
 *
 * Display rule: blanks, spreadsheet errors and username-looking values fold
 * into one "Unknown" row; duplicates that differ only in case/spacing merge.
 */

export interface TypeCount {
  type: string | null | undefined;
  count: number | null | undefined;
}

export interface TypeBar {
  label: string;
  count: number;
}

export const UNKNOWN_TYPE = 'Unknown';

/** Placeholder / spreadsheet-error values that mean "no type recorded". */
const PLACEHOLDERS = new Set([
  '', '-', '--', 'N/A', '#N/A', 'NA', '#NA', 'NIL', 'NULL', 'NONE', 'UNKNOWN',
  '#REF!', '#VALUE!', '#NAME?', '#DIV/0!', '0',
]);

/**
 * Single words that are real vehicle types even though they are one all-caps
 * token, so the username heuristic must never fold them. Covers the Maximo
 * asset types and the ops workbook bands (see src/lib/standbyVehicles.ts).
 */
const KNOWN_TYPE_WORDS = new Set([
  'CAR', 'SEDAN', 'SALOON', 'HATCHBACK', 'COUPE', 'SUV', 'MPV', 'VAN', 'MINIVAN',
  'LORRY', 'TRUCK', 'PICKUP', 'BUS', 'MINIBUS', 'COACH', 'TRAILER', 'TIPPER',
  'TANKER', 'MOTORCYCLE', 'MOTORBIKE', 'SCOOTER', 'CONTI', 'CONTINENTAL',
  'PASSENGER', 'COMMERCIAL', 'GOODS', 'LIMOUSINE', 'TAXI', 'WAGON', 'ESTATE',
  'CONVERTIBLE', 'CROSSOVER', 'FORKLIFT', 'EXCAVATOR', 'CRANE', 'AMBULANCE',
  'REFRIGERATED', 'ELECTRIC', 'HYBRID',
]);

/**
 * A value looks like a username when it is one all-caps token of 8+ letters
 * (no spaces, digits or punctuation), is not a known vehicle-type word, and
 * does not appear as a word inside any other observed type label.
 * Conservative on purpose: 'LORRY', 'PANEL VAN', 'Small Sedan' all survive.
 */
function looksLikeUsername(value: string, otherWords: ReadonlySet<string>): boolean {
  if (!/^[A-Z]{8,}$/.test(value)) return false;
  if (KNOWN_TYPE_WORDS.has(value)) return false;
  return !otherWords.has(value);
}

function wordsOfMultiWordLabels(labels: readonly string[]): Set<string> {
  const words = new Set<string>();
  for (const l of labels) {
    const parts = l.toUpperCase().split(/[^A-Z]+/).filter(Boolean);
    if (parts.length > 1) parts.forEach((p) => words.add(p));
  }
  return words;
}

function cleanLabel(raw: string | null | undefined): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim();
}

/** Display label for one raw type value, given the other observed labels' words. */
export function normalizeVehicleType(raw: string | null | undefined, otherWords: ReadonlySet<string> = new Set()): string {
  const label = cleanLabel(raw);
  if (PLACEHOLDERS.has(label.toUpperCase())) return UNKNOWN_TYPE;
  if (looksLikeUsername(label, otherWords)) return UNKNOWN_TYPE;
  return label;
}

/** Normaliser bound to a set of observed labels (their words protect real multi-word types). */
export function makeVehicleTypeNormalizer(labels: readonly (string | null | undefined)[]): (raw: string | null | undefined) => string {
  const otherWords = wordsOfMultiWordLabels(labels.map(cleanLabel));
  return (raw) => normalizeVehicleType(raw, otherWords);
}

/**
 * Normalise, merge duplicates (case-insensitive), sort by count desc with
 * "Unknown" last, and drop zero rows.
 */
export function groupVehicleTypes(rows: readonly TypeCount[] | null | undefined): TypeBar[] {
  const list = rows ?? [];
  const otherWords = wordsOfMultiWordLabels(list.map((r) => cleanLabel(r.type)));
  const merged = new Map<string, TypeBar>();
  for (const r of list) {
    const count = Number(r.count) || 0;
    if (count <= 0) continue;
    const label = normalizeVehicleType(r.type, otherWords);
    const key = label.toUpperCase();
    const prev = merged.get(key);
    merged.set(key, prev ? { label: prev.label, count: prev.count + count } : { label, count });
  }
  return [...merged.values()].toSorted((a, b) => {
    const aUnknown = a.label === UNKNOWN_TYPE;
    if (aUnknown !== (b.label === UNKNOWN_TYPE)) return aUnknown ? 1 : -1;
    return b.count - a.count;
  });
}
