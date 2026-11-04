/**
 * Pre-open check ref `POC-YYYY-NNNNN` (spec 2026-11-02): per-year sequence.
 * Numbers are allocated server-side (src/server/preopen/refNo.ts); this is the
 * pure format shared with the UI.
 */
export const PREOPEN_SEQ_MAX = 99_999;

const PATTERN = /^POC-(\d{4})-(\d{5})$/;

export function formatPreopenRef(year: number, seq: number): string {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) throw new RangeError(`Invalid pre-open year ${year}`);
  if (!Number.isInteger(seq) || seq < 1 || seq > PREOPEN_SEQ_MAX) throw new RangeError(`Pre-open sequence ${seq} out of range`);
  return `POC-${year}-${String(seq).padStart(5, '0')}`;
}

export function parsePreopenRef(value: string): { year: number; seq: number } | null {
  const m = PATTERN.exec(value.trim().toUpperCase());
  if (!m) return null;
  const seq = Number(m[2]);
  return seq >= 1 ? { year: Number(m[1]), seq } : null;
}
