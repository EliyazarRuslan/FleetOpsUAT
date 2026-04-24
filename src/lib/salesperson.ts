/**
 * Salesperson name normalization helpers.
 *
 * The authoritative master list lives in the (upcoming) `fc_salespersons` table,
 * where all names are stored UPPERCASE. Because upstream sources (Fabric, MSSQL
 * snapshots, CSV imports) may drift in casing, we normalize on render and on
 * form submit so the UI is invariant to source-side casing changes.
 *
 * Use {@link normalizeSalesperson} for comparisons, filter predicates, and
 * form submissions. Use {@link displaySalesperson} in JSX to render a value
 * to the screen (returns an em-dash placeholder when blank).
 */

export function normalizeSalesperson(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw).trim().toUpperCase();
}

export function displaySalesperson(raw: string | null | undefined): string {
  const v = normalizeSalesperson(raw);
  return v || '—';
}
