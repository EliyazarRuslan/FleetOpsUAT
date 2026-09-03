/**
 * Multiple contact numbers in one text column.
 *
 * Detailing jobs / breakdown cases keep a single `contact_number` /
 * `customer_phone` string so every existing reader (runner page, SMS, PDFs,
 * exports) keeps working; the UI edits it as a list joined with " / ".
 */
export const CONTACT_SEPARATOR = ' / ';
export const MAX_CONTACTS = 5;
/** Column width after scripts/widen-contact-columns.ts. */
export const CONTACTS_MAX_LEN = 255;

/** Split a stored string into individual numbers (tolerates "/", ",", ";", newlines). */
export function splitContacts(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(/\s*[\/,;\n]\s*/)
    .map((v) => v.trim())
    .filter(Boolean);
}

/** Join edited rows back into the stored string, dropping blanks and duplicates. */
export function joinContacts(values: readonly string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const v = raw.trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out.slice(0, MAX_CONTACTS).join(CONTACT_SEPARATOR);
}

/** Digits/`+` only — what `tel:` links need. */
export function telHref(value: string): string {
  return `tel:${value.replace(/[^+\d]/g, '')}`;
}
