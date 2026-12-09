/**
 * Stable React keys for a list whose items can repeat: the item's own key, plus
 * `#n` from its second occurrence on (`a`, `b`, `a#2`). Unlike an array index,
 * an item keeps its key when other kinds of item are added or removed before it.
 */
export function withOccurrenceKeys<T>(items: readonly T[], keyOf: (item: T) => string): { item: T; key: string }[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = keyOf(item);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return { item, key: count === 1 ? base : `${base}#${count}` };
  });
}
