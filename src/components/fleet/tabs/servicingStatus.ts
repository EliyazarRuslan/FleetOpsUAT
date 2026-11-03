/**
 * Fleet Listing servicing levels (fc_fleet_listing.servicing_overdue), as the
 * ops sheet writes them: "4.Overdue", "3.Servicing Due", "2.Due Soon",
 * "1.Not Due". Shared by the filter dropdown and GET /api/fleet/facets.
 */

/** Filter value for rows with no servicing level. */
export const NO_SERVICING_STATUS = '__none__';
/** Filter value for the combined "Overdue or due" view (the old `overdue=servicing`). */
export const DUE_OR_OVERDUE = 'due-or-overdue';
export const DUE_LEVELS: readonly string[] = ['3.Servicing Due', '4.Overdue'];

const KNOWN: Record<string, string> = {
  '4.OVERDUE': 'Overdue',
  '3.SERVICING DUE': 'Servicing due',
  '2.DUE SOON': 'Due soon',
  '1.NOT DUE': 'Not due',
};

function sentenceCase(text: string): string {
  const lower = text.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function servicingLabel(raw: string): string {
  if (raw === NO_SERVICING_STATUS) return 'No servicing status';
  const text = raw.trim();
  return KNOWN[text.toUpperCase()] ?? sentenceCase(text.replace(/^\d+\.\s*/, ''));
}

export interface FacetCount {
  value: string;
  count: number;
}

export interface FacetOption {
  value: string;
  label: string;
  count?: number;
}

/** Leading level number ("4.") — higher is more urgent; unnumbered and "none" sort last. */
function urgency(value: string): number {
  if (value === NO_SERVICING_STATUS) return -2;
  const m = /^(\d+)\./.exec(value.trim());
  return m ? Number(m[1]) : -1;
}

/** "All servicing", "Overdue or due", then every level in the data, most urgent first. */
export function servicingOptions(facets: readonly FacetCount[]): FacetOption[] {
  const due = facets.filter((f) => DUE_LEVELS.includes(f.value)).reduce((sum, f) => sum + f.count, 0);
  const levels = facets
    .toSorted((a, b) => urgency(b.value) - urgency(a.value) || a.value.localeCompare(b.value))
    .map((f) => ({ value: f.value, label: servicingLabel(f.value), count: f.count }));
  return [{ value: '', label: 'All servicing' }, { value: DUE_OR_OVERDUE, label: 'Overdue or due', count: due }, ...levels];
}
