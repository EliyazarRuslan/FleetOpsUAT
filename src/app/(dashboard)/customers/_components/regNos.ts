/**
 * Registration numbers arrive as one comma-joined string (`STRING_AGG` in
 * `/api/customers`). The table shows the first plate plus "+N"; the full list
 * goes in the tooltip and the screen-reader label.
 */
export interface RegNoSummary {
  /** First plate, or '' when the customer has none. */
  first: string;
  /** How many more plates follow the first. */
  extra: number;
  /** Every plate, trimmed, blanks and duplicates dropped, source order kept. */
  all: string[];
}

export function splitRegNos(raw: string | null | undefined): RegNoSummary {
  const all = [...new Set((raw ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
  return { first: all[0] ?? '', extra: Math.max(0, all.length - 1), all };
}

/** Accessible label / tooltip text listing every plate. */
export function regNoListLabel({ all }: RegNoSummary): string {
  if (all.length === 0) return 'No registration numbers';
  return `${all.length === 1 ? 'Registration number' : `${all.length} registration numbers`}: ${all.join(', ')}`;
}
