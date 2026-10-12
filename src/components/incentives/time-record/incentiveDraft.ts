/** Edit-mode rules for the incentive tables: one row per incentive type. */

const key = (type: string): string => type.trim().toLowerCase();

/** Types picked on more than one row (first spelling kept), ignoring case, spaces and blanks. */
export function duplicateTypes(types: readonly string[]): string[] {
  const seen = new Map<string, string>();
  const dupes = new Map<string, string>();
  for (const type of types) {
    const k = key(type);
    if (k === '') continue;
    if (seen.has(k)) dupes.set(k, seen.get(k) ?? type.trim());
    else seen.set(k, type.trim());
  }
  return [...dupes.values()];
}

/**
 * Types row `index` may pick: the catalogue (plus its own saved custom type)
 * minus every type already used on another row.
 */
export function typeOptionsFor(catalogue: readonly string[], rowTypes: readonly string[], index: number): string[] {
  const own = rowTypes[index]?.trim() ?? '';
  const taken = new Set(rowTypes.flatMap((t, i) => (i === index || key(t) === '' ? [] : [key(t)])));
  const inCatalogue = catalogue.some((t) => key(t) === key(own));
  const all = own !== '' && !inCatalogue ? [...catalogue, own] : [...catalogue];
  return all.filter((t) => !taken.has(key(t)));
}
