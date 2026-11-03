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

/**
 * One identity source for the dashboard. Several APIs still hand back an
 * email (web edits, cancels, moves) or a CCE code (Excel / MX imports) where
 * a person belongs. `usePeopleDirectory()` loads the name lists the UI may
 * read; `resolvePerson` turns any of those identifiers into a display name.
 * Without a match, an email becomes a name built from its local part
 * ("tan.ah.kow@…" → "Tan Ah Kow") — the dashboard never shows an address.
 */
export interface PersonRecord {
  name: string | null | undefined;
  email?: string | null;
  /** CCE / staff code, e.g. SHIRLEENCHIUXY. */
  code?: string | null;
}

export interface PeopleDirectory {
  byEmail: ReadonlyMap<string, string>;
  byCode: ReadonlyMap<string, string>;
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const EMAIL_EXACT = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

export const EMPTY_PEOPLE_DIRECTORY: PeopleDirectory = { byEmail: new Map(), byCode: new Map() };

export function buildPeopleDirectory(records: Iterable<PersonRecord>): PeopleDirectory {
  const byEmail = new Map<string, string>();
  const byCode = new Map<string, string>();
  for (const record of records) {
    const name = record.name?.trim();
    if (!name) continue;
    const email = record.email?.trim().toLowerCase();
    const code = record.code?.trim().toUpperCase();
    if (email && !byEmail.has(email)) byEmail.set(email, name);
    if (code && !byCode.has(code)) byCode.set(code, name);
  }
  return { byEmail, byCode };
}

function titleCase(text: string): string {
  return text.replace(/\b([a-z])([a-z]*)/gi, (_, first: string, rest: string) => first.toUpperCase() + rest.toLowerCase());
}

/** "tan.ah.kow@goldbellcorp.com" → "Tan Ah Kow". */
export function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? email;
  return titleCase(local.replace(/[._-]+/g, ' ').replace(/\d+/g, '').trim()) || email;
}

/** Any person identifier (name, email, CCE code) → display name, '—' when blank. */
export function resolvePerson(value: string | null | undefined, directory: PeopleDirectory = EMPTY_PEOPLE_DIRECTORY): string {
  const text = value?.trim() ?? '';
  if (!text) return '—';
  if (EMAIL_EXACT.test(text)) return directory.byEmail.get(text.toLowerCase()) ?? nameFromEmail(text);
  const byCode = directory.byCode.get(text.toUpperCase());
  if (byCode) return byCode;
  return text === 'system' ? 'System' : text;
}

/** Replace every email inside a sentence ("Edited by a@b.com") with a display name. */
export function humanisePeopleInText(text: string, directory: PeopleDirectory = EMPTY_PEOPLE_DIRECTORY): string {
  return text.replace(EMAIL, (email) => resolvePerson(email, directory));
}

/**
 * Up-to-two-letter avatar initials: first + last word, or the first two
 * letters of a lone word. "Tan Ah Kow" → "TK", "Rizal" → "RI", blank → "?".
 */
export function initialsOf(name: string | null | undefined): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}
