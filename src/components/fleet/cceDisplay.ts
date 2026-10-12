/**
 * Fleet sheet cells (fc_fleet_listing.cce_customer / backup_cce and the
 * per-module `cce` columns) were imported from Excel, so unassigned owners
 * often arrive as spreadsheet error/placeholder text ("#N/A", "N/A", "-")
 * rather than NULL. Display-only cleanup — the stored value is untouched.
 */
export const CCE_PLACEHOLDERS: readonly string[] = ['', '#N/A', 'N/A', 'NA', '#REF!', '#VALUE!', '#NAME?', '-', '—', '–', '0', 'NULL', 'NIL', 'NONE'];
const PLACEHOLDERS = new Set(CCE_PLACEHOLDERS);

export const UNASSIGNED_LABEL = 'Unassigned';

/** The real name in a CCE/person cell, or null when it is a placeholder. */
export function cleanCce(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return PLACEHOLDERS.has(text.toUpperCase()) ? null : text;
}

/** Plain-text CCE for summaries, chart labels and tooltips. */
export function cceLabel(value: unknown): string {
  return cleanCce(value) ?? UNASSIGNED_LABEL;
}
