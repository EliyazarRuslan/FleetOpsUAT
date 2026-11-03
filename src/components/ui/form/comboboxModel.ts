/** Pure helpers behind `Combobox` — filtering, rows, keyboard movement. */

export interface ComboboxOption {
  value: string;
  label: string;
  /** Muted secondary text (e.g. model · customer for a plate). Also searched. */
  hint?: string;
}

/** A rendered row: a real option, or the explicit "use what I typed" row. */
export interface ComboboxRow extends ComboboxOption {
  freeText?: boolean;
}

export interface FreeTextConfig {
  allowFreeText?: boolean;
  /** Label for the free-text row; defaults to `Use 'q'`. */
  freeTextLabel?: (query: string) => string;
}

function norm(s: string | undefined): string {
  return (s ?? '').trim().toLowerCase();
}

/** Options whose label or hint contains the query; prefix matches first. */
export function filterOptions(options: readonly ComboboxOption[], query: string): ComboboxOption[] {
  const q = norm(query);
  if (!q) return [...options];
  const prefix: ComboboxOption[] = [];
  const contains: ComboboxOption[] = [];
  for (const o of options) {
    // Search text is "label hint"; position 0 = prefix match on the label.
    const at = `${norm(o.label)} ${norm(o.hint)}`.indexOf(q);
    if (at === 0) prefix.push(o);
    else if (at > 0) contains.push(o);
  }
  return [...prefix, ...contains];
}

/** The option whose value or label equals the typed text (case-insensitive), if any. */
export function matchOption(options: readonly ComboboxOption[], typed: string): ComboboxOption | undefined {
  const t = norm(typed);
  if (!t) return undefined;
  return options.find((o) => norm(o.value) === t || norm(o.label) === t);
}

/** "Pick a plate from the list" — shown when typed text matches no option. */
export function pickMessage(singularNoun: string): string {
  const article = /^[aeiou]/i.test(singularNoun) ? 'an' : 'a';
  return `Pick ${article} ${singularNoun} from the list`;
}

/** Rows to render: filtered options plus, when allowed, an explicit free-text row. */
export function buildComboboxRows(
  options: readonly ComboboxOption[],
  query: string,
  config: FreeTextConfig,
): ComboboxRow[] {
  const rows: ComboboxRow[] = filterOptions(options, query);
  const typed = query.trim();
  if (!config.allowFreeText || !typed) return rows;
  const exact = options.some((o) => norm(o.value) === norm(typed) || norm(o.label) === norm(typed));
  if (exact) return rows;
  const label = config.freeTextLabel ? config.freeTextLabel(typed) : `Use '${typed}'`;
  return [...rows, { value: typed, label, freeText: true }];
}

/** "No plates match 'q'" — or a neutral line when nothing is typed. */
export function emptyMessage(noun: string, query: string): string {
  const q = query.trim();
  return q ? `No ${noun} match '${q}'` : `No ${noun} to show`;
}

/** Next active index for arrow / Home / End; -1 for an empty list. */
export function moveActive(current: number, step: number | 'first' | 'last', count: number): number {
  if (count <= 0) return -1;
  if (step === 'first') return 0;
  if (step === 'last') return count - 1;
  return Math.min(Math.max(current + step, 0), count - 1);
}

/** Text shown in the closed input: the option label, else the stored value. */
export function selectedLabel(options: readonly ComboboxOption[], value: string): string {
  return options.find((o) => o.value === value)?.label ?? value;
}
