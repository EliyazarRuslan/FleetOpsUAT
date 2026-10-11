/**
 * People display: always prefer a person's display name over a username or
 * numeric id. Pass every candidate the row has, most human first; the first
 * non-empty value wins.
 *
 *   displayPerson(row.requestedByName, row.requestedBy)
 *
 * A raw username (SHIRLEENCHIUXY) or id is only shown when the API returns
 * nothing better — those endpoints are listed in the UI cleanup report.
 */
export function displayPerson(...candidates: Array<string | number | null | undefined>): string {
  for (const candidate of candidates) {
    const text = candidate == null ? '' : String(candidate).trim();
    if (text) return text;
  }
  return '—';
}
