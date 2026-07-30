/**
 * Turn a stored audit value into something renderable.
 *
 * `old_value` / `new_value` are free-text columns: most hold a scalar the user
 * typed, but structured fields (notably `workshopScopes`, a JSON array of
 * `{ workshop, scope }`) hold serialized JSON. Showing that raw is the second
 * half of the old view's readability problem, so JSON is parsed into pairs the
 * UI can render as chips.
 */

export interface ValuePair {
  key: string;
  value: string;
}

export type ParsedValue =
  /** null, empty string, or a whitespace-only value. */
  | { kind: 'empty' }
  | { kind: 'text'; text: string }
  /** A JSON object — rendered as key:value chips. */
  | { kind: 'pairs'; pairs: ValuePair[] }
  /** A JSON array — each entry parsed one level further. */
  | { kind: 'list'; items: ParsedValue[] };

/** Arrays longer than this fall back to text so one row can't flood the view. */
const MAX_LIST_ITEMS = 12;

function scalarToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function objectToPairs(obj: Record<string, unknown>): ValuePair[] {
  return Object.entries(obj).reduce<ValuePair[]>((acc, [key, raw]) => {
    const value = scalarToText(raw);
    if (value !== '') acc.push({ key, value });
    return acc;
  }, []);
}

/** One level of structure only — nested containers collapse to compact JSON. */
function fromJson(value: unknown, depth: number): ParsedValue {
  if (value === null || value === undefined) return { kind: 'empty' };

  if (Array.isArray(value)) {
    if (depth > 0 || value.length === 0 || value.length > MAX_LIST_ITEMS) {
      return { kind: 'text', text: JSON.stringify(value) };
    }
    return { kind: 'list', items: value.map((item) => fromJson(item, depth + 1)) };
  }

  if (isPlainObject(value)) {
    const pairs = objectToPairs(value);
    if (pairs.length === 0) return { kind: 'empty' };
    return { kind: 'pairs', pairs };
  }

  const text = scalarToText(value);
  return text === '' ? { kind: 'empty' } : { kind: 'text', text };
}

export function parseAuditValue(raw: string | null | undefined): ParsedValue {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed === '—') return { kind: 'empty' };

  // Only attempt JSON when the value actually looks like a container; a bare
  // "123" or "true" is a scalar the user typed, not a payload to unwrap.
  const looksStructured = /^[[{]/.test(trimmed);
  if (looksStructured) {
    try {
      return fromJson(JSON.parse(trimmed), 0);
    } catch {
      // Truncated at 2000 chars by the writer, so malformed JSON is expected.
      return { kind: 'text', text: trimmed };
    }
  }

  return { kind: 'text', text: trimmed };
}

/** True when a change has no previous value — rendered as "set to X". */
export function isInitialSet(oldValue: ParsedValue): boolean {
  return oldValue.kind === 'empty';
}
