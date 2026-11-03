/**
 * Search-box normaliser for vehicle plates. Users type plates the way they
 * are painted ("SNC 1234 A", "snc1234a"); the registers store them without
 * spaces in upper case. A query that looks like a Singapore plate (or the
 * start of one: up to 3 letters, then up to 4 digits, then an optional check
 * letter) is compacted and uppercased; anything else is only trimmed so names
 * and models still search as typed.
 */
const PLATE_LIKE = /^[a-z]{1,3}(?:\s*\d{1,4}(?:\s*[a-z])?)?$/i;

export function normalisePlateQuery(raw: string): string {
  const text = raw.trim();
  if (!PLATE_LIKE.test(text)) return text;
  return text.replace(/\s+/g, '').toUpperCase();
}
