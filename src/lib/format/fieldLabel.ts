import { ACCESS_MODULES } from '@/lib/accessCatalog';

/**
 * Field key → human label for visible labels and aria-labels, so screen
 * readers hear "Edit Job PIC" rather than "Edit jobPic".
 *
 * Order: the access catalog's admin label (first module that defines the key
 * wins), else a humanized key. Both are sentence-cased, keeping acronyms.
 */

/** Words always written in capitals. */
const ACRONYMS = new Set([
  'pic', 'cce', 'ccr', 'srt', 'vep', 'id', 'eta', 'nric', 'uen', 'ev', 'pdf',
  'url', 'sgd', 'rpl', 'mx', 'ax', 'crm', 'iu', 'gps', 'po', 'wo', 'vin',
]);

const CATALOG_LABEL = new Map<string, string>();
for (const m of ACCESS_MODULES) {
  for (const f of m.fields) {
    if (!CATALOG_LABEL.has(f.key)) CATALOG_LABEL.set(f.key, f.label);
  }
}

function caseWord(word: string, index: number): string {
  const lower = word.toLowerCase();
  if (ACRONYMS.has(lower)) return lower.toUpperCase();
  // An all-caps word of 2+ letters in the source is an acronym already.
  if (word.length > 1 && /^[A-Z0-9]+$/.test(word) && /[A-Z]/.test(word)) return word;
  return index === 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
}

/** "Veh Repl Remarks" → "Veh repl remarks"; acronyms stay upper case. */
function sentenceCase(label: string): string {
  return label
    .split(/\s+/)
    .filter(Boolean)
    .map(caseWord)
    .join(' ');
}

/** camelCase / snake_case / kebab-case → space-separated words. */
function splitKey(key: string): string {
  return key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}

/** Human, sentence-case label for a field key (or an already human label). */
export function fieldLabel(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  const catalog = CATALOG_LABEL.get(trimmed);
  return sentenceCase(catalog ?? splitKey(trimmed));
}

/** aria-label for the control that starts editing a field: "Edit Job PIC". */
export function editFieldLabel(key: string): string {
  return `Edit ${fieldLabel(key)}`;
}

/** aria-label for a field the role cannot edit: "Job scope (read-only)". */
export function readOnlyFieldLabel(key: string): string {
  return `${fieldLabel(key)} (read-only)`;
}
