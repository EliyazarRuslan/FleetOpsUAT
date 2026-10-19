// Pure vendor-name matching for auto-release (spec §5.2): the CCR's free-text
// workshop name → one active WORKSHOP vendor, or null (CCE picks the vendor).

/** Trailing company suffixes, already punctuation-free ("pte. ltd." → "pte ltd"). */
const COMPANY_SUFFIXES: readonly string[] = ['private limited', 'pte ltd', 'ltd', 'llp', 'co'];

/** lowercase → strip punctuation → collapse spaces → drop trailing company suffixes. */
export function normaliseVendorName(name: string | null | undefined): string {
  let s = String(name ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of COMPANY_SUFFIXES) {
      if (s.endsWith(` ${suffix}`)) {
        s = s.slice(0, -(suffix.length + 1)).trim();
        changed = true;
      }
    }
  }
  return s;
}

/** Normalised exact-name match; none or ambiguous (two vendors normalise equal) → null. */
export function resolveVendorByName(
  name: string | null,
  vendors: ReadonlyArray<{ id: string; name: string }>,
): string | null {
  const wanted = normaliseVendorName(name);
  if (!wanted) return null;
  const matches = vendors.filter((v) => normaliseVendorName(v.name) === wanted);
  return matches.length === 1 ? matches[0].id : null;
}
