/**
 * Incident ID `ACC-YYYY-NNNNN` (spec 2026-10-23 §2.6): per-year sequence,
 * shown everywhere; the MX accident no. stays a separate field. Numbers are
 * allocated server-side (src/server/accidents/incidentNo.ts); this is the
 * pure format shared with the UI.
 */
export const INCIDENT_SEQ_MAX = 99_999;

const PATTERN = /^ACC-(\d{4})-(\d{5})$/;

export function formatIncidentNo(year: number, seq: number): string {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) throw new RangeError(`Invalid incident year ${year}`);
  if (!Number.isInteger(seq) || seq < 1 || seq > INCIDENT_SEQ_MAX) throw new RangeError(`Incident sequence ${seq} out of range`);
  return `ACC-${year}-${String(seq).padStart(5, '0')}`;
}

export function parseIncidentNo(value: string): { year: number; seq: number } | null {
  const m = PATTERN.exec(value.trim().toUpperCase());
  if (!m) return null;
  const seq = Number(m[2]);
  return seq >= 1 ? { year: Number(m[1]), seq } : null;
}
