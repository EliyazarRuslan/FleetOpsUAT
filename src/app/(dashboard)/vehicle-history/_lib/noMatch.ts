/**
 * Plate suggestions match on "contains", so once a typed prefix returned no
 * fleet plate, every longer text starting with it can't match either. Lets the
 * search say "Not in fleet register" instantly, without waiting for the
 * debounce and another request.
 */
export function knownNoMatch(
  text: string,
  cached: (query: string) => readonly unknown[] | undefined,
  minLength = 2,
): boolean {
  const q = text.trim();
  for (let end = minLength; end <= q.length; end += 1) {
    if (cached(q.slice(0, end))?.length === 0) return true;
  }
  return false;
}
