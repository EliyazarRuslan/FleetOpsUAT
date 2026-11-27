/** Limousine → Rates → Rate Log: one entry per changed rate cell, named by its
 *  item path ("General Rates - Normal Period - 44-Seater - Transfer Standard")
 *  with the value before and after. Pure helpers — the diff (server) and the
 *  search tokens (server SQL + client) share them. */
import { MALAYSIA_DESTINATIONS, MALAYSIA_DESTINATION_LABEL } from './limousineTrip';
import { CHAUFFEUR_RATE_FIELDS, type MalaysiaRates } from './limousineRates';

export const RATE_LOG_SOURCES = ['GENERAL', 'SUBCON'] as const;
export type RateLogSource = (typeof RATE_LOG_SOURCES)[number];
export const RATE_LOG_SOURCE_LABEL: Record<RateLogSource, string> = { GENERAL: 'General Rates', SUBCON: 'Subcon Rates' };

export const RATE_LOG_PATH_MAX = 400;
export const RATE_LOG_VALUE_MAX = 500;
export const RATE_LOG_PERIOD_LABEL = { standard: 'Normal Period', peak: 'Peak Period' } as const;

/** One changed cell: '' = not set (added / removed). Values are display text ("S$100.00", "3 hrs"). */
export interface RateChange { path: string; oldValue: string; newValue: string }

/** A logged change, as GET /api/limousine/rate-log returns it. */
export interface RateLogEntry extends RateChange { id: string; batchId: string; changedAt: string; changedBy: string; source: RateLogSource }

export type RateValueKind = 'money' | 'hours' | 'text';
export interface RateLogField { key: string; label: string; kind: RateValueKind }

export const ratePath = (parts: readonly string[]) => parts.map((p) => p.trim().replace(/\s+/g, ' ')).filter(Boolean).join(' - ');

/** Display text for a stored value; '' stays '' (not set). */
export function rateValueText(value: string | null | undefined, kind: RateValueKind): string {
  const v = (value ?? '').trim();
  if (!v || kind === 'text') return v;
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  return kind === 'money' ? `S$${n.toFixed(2)}` : `${n} hr${n === 1 ? '' : 's'}`;
}

/** Chauffeur Hourly Rates cells: "Weekday non-midnight (0700 – 2259hrs)". */
export const CHAUFFEUR_LOG_FIELDS: readonly RateLogField[] = CHAUFFEUR_RATE_FIELDS.map((f) => ({ key: f.key, label: `${f.band} (${f.label})`, kind: 'money' }));

/** Same value? Numbers compare as numbers ("100" = "100.00"). */
function sameValue(a: string, b: string, kind: RateValueKind) {
  const x = a.trim();
  const y = b.trim();
  if (x === y) return true;
  if (kind === 'text' || !x || !y) return false;
  return Number(x) === Number(y);
}

/** Changed cells of one record (a matrix row, the chauffeur bands, …). */
export function diffCells(prefix: readonly string[], before: Readonly<Record<string, string>> | null | undefined, after: Readonly<Record<string, string>> | null | undefined, fields: readonly RateLogField[]): RateChange[] {
  return fields.flatMap((f) => {
    const old = before?.[f.key] ?? '';
    const next = after?.[f.key] ?? '';
    return sameValue(old, next, f.kind) ? [] : [{ path: ratePath([...prefix, f.label]), oldValue: rateValueText(old, f.kind), newValue: rateValueText(next, f.kind) }];
  });
}

interface MatrixRow { vehicleType: string; values: Readonly<Record<string, string>> }
const vehicleKey = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();

/** Changed cells of a vehicle matrix, row by row (vehicle type, case/spacing ignored).
 *  complete: `after` is the whole matrix, so a row missing from it was removed;
 *  otherwise only the rows sent are compared (General Rates saves edited rows). */
export function diffMatrix(prefix: readonly string[], before: readonly MatrixRow[], after: readonly MatrixRow[], fields: readonly RateLogField[], { complete }: { complete: boolean }): RateChange[] {
  const old = new Map(before.map((r) => [vehicleKey(r.vehicleType), r]));
  const seen = new Set<string>();
  const changes = after.flatMap((row) => {
    const key = vehicleKey(row.vehicleType);
    seen.add(key);
    return diffCells([...prefix, row.vehicleType], old.get(key)?.values, row.values, fields);
  });
  if (complete) {
    for (const row of before) if (!seen.has(vehicleKey(row.vehicleType))) changes.push(...diffCells([...prefix, row.vehicleType], row.values, null, fields));
  }
  return changes;
}

const MALAYSIA_FIELDS: readonly RateLogField[] = [
  { key: 'minHours', label: 'Minimum booking', kind: 'hours' },
  { key: 'rate', label: 'Rate per hour', kind: 'money' },
];

/** Changed Malaysia Disposal cells, per destination. */
export function diffMalaysia(prefix: readonly string[], before: MalaysiaRates | null | undefined, after: MalaysiaRates | null | undefined): RateChange[] {
  return MALAYSIA_DESTINATIONS.flatMap((d) => diffCells([...prefix, MALAYSIA_DESTINATION_LABEL[d]], before?.[d], after?.[d], MALAYSIA_FIELDS));
}

/** Search words: letters/digits only, lower case, at most 10 — so
 *  "General rate - Normal Period - 44 seater" finds "General Rates - Normal Period - 44-Seater - …". */
export function rateLogSearchTokens(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean))].slice(0, 10);
}

/** Every search word appears in the text (the server's LIKE test, for the client). */
export const matchesRateLogSearch = (text: string, tokens: readonly string[]) => {
  const t = text.toLowerCase();
  return tokens.every((w) => t.includes(w));
};
