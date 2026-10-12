export interface ExportButtonItem {
  type: string;
  /** What the file contains, sentence case: "Workshop jobs". */
  label: string;
  /** Query params for a filtered export (e.g. the page's date range); blank values are dropped. */
  params?: Record<string, string>;
  /** Download endpoint when it is not `/api/export/{type}` (e.g. a module's own export route). */
  path?: string;
  /** Scope text shown after "Export (.xlsx) ·" when the default wording doesn't fit (e.g. the board's date). */
  scope?: string;
}

function activeParams(params: Record<string, string> | undefined): Array<[string, string]> {
  return Object.entries(params ?? {}).filter(([, v]) => v.trim() !== '');
}

export function exportHref({ type, params, path }: ExportButtonItem): string {
  const query = new URLSearchParams(activeParams(params)).toString();
  return `${path ?? `/api/export/${type}`}${query ? `?${query}` : ''}`;
}

/** "All workshop jobs" for an unfiltered export, "Current filters" when filter params apply. */
export function exportScopeText(item: ExportButtonItem): string {
  if (item.scope?.trim()) return item.scope.trim();
  if (activeParams(item.params).length > 0) return 'Current filters';
  const label = item.label.trim();
  if (/^all\s/i.test(label)) return `All ${label.slice(4)}`;
  // Proper nouns and acronyms ("Command Center jobs", "CCE follow-ups") keep
  // their capitals; an ordinary sentence-case label is lowercased.
  const properNoun = /[A-Z]/.test(label.slice(1));
  return `All ${properNoun ? label : label.charAt(0).toLowerCase() + label.slice(1)}`;
}
