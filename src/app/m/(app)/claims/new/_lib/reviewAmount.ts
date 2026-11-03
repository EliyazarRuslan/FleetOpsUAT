/** Parsed amount for the pre-submit review, or null when it is not a positive number yet. */
export function reviewAmount(raw: string): number | null {
  const n = Number.parseFloat(raw);
  return raw.trim() && Number.isFinite(n) && n > 0 ? n : null;
}
