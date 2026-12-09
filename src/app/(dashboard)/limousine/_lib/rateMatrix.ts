import { emptyRateValues, isRateFieldValueValid, RATE_FIELDS, rateKeyOf, type RateValues } from '@/lib/limousineRates';

/** One vehicle model in Rates: its option id (null = no longer in the Vehicle
 *  type list, only leftover rates) and its saved values. */
export interface MatrixRow { name: string; optionId: string | null; saved: RateValues }
export interface RateRow { vehicleType: string; values: RateValues }
export interface OptionRow { id: string; name: string }

export const sameRateValues = (a: RateValues, b: RateValues) => RATE_FIELDS.every((f) => a[f.key].trim() === b[f.key].trim());

/** Every Vehicle type (with its saved rates, or blank), then rates whose type is
 *  gone from the list; sorted by name. */
export function buildMatrixRows(types: readonly OptionRow[], rates: readonly RateRow[]): MatrixRow[] {
  const savedByKey = new Map(rates.map((r) => [rateKeyOf(r.vehicleType), r.values]));
  const rows: MatrixRow[] = types.map((t) => ({ name: t.name, optionId: t.id, saved: savedByKey.get(rateKeyOf(t.name)) ?? emptyRateValues() }));
  const listed = new Set(rows.map((row) => rateKeyOf(row.name)));
  for (const r of rates) {
    const key = rateKeyOf(r.vehicleType);
    if (listed.has(key)) continue;
    listed.add(key);
    rows.push({ name: r.vehicleType, optionId: null, saved: r.values });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

/** A row's values as edited (else as saved). */
export const matrixValuesOf = (row: MatrixRow, draft: Record<string, RateValues>) => draft[rateKeyOf(row.name)] ?? row.saved;

/** The rows whose edited values differ from the saved ones. */
export function changedMatrixRows(rows: readonly MatrixRow[], draft: Record<string, RateValues>): MatrixRow[] {
  return rows.filter((row) => draft[rateKeyOf(row.name)] && !sameRateValues(draft[rateKeyOf(row.name)], row.saved));
}

export function matrixValid(rows: readonly MatrixRow[], draft: Record<string, RateValues>): boolean {
  return rows.every((row) => RATE_FIELDS.every((f) => isRateFieldValueValid(f, matrixValuesOf(row, draft)[f.key])));
}

/** "  Toyota   Alphard " → "Toyota Alphard". */
export const cleanModelName = (name: string | undefined) => name?.trim().replace(/\s+/g, ' ') ?? '';

export function isDuplicateModel(rows: readonly MatrixRow[], name: string): boolean {
  return Boolean(name) && rows.some((row) => rateKeyOf(row.name) === rateKeyOf(name));
}

/** The new vehicle model row can be added: a fresh name and valid values. */
export function newModelValid(adding: { values: RateValues } | null, name: string, duplicate: boolean): boolean {
  if (!adding || !name || duplicate) return false;
  return RATE_FIELDS.every((f) => isRateFieldValueValid(f, adding.values[f.key]));
}

/** The draft without one row's edits. */
export function withoutDraftRow(draft: Record<string, RateValues>, name: string): Record<string, RateValues> {
  const key = rateKeyOf(name);
  return Object.fromEntries(Object.entries(draft).filter(([k]) => k !== key));
}
