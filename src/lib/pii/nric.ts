/**
 * Singapore NRIC / FIN helpers (spec 2026-10-23 §3.6). Format check with the
 * checksum letter for S/T (citizens, PR), F/G (FIN before 2022) and M (FIN
 * from 2022). Safe on the client: nothing here stores or decrypts.
 *
 * Display rule: everywhere except the signed PDF and the audited reveal, an
 * NRIC is shown masked (`S****567A`).
 */
const WEIGHTS = [2, 7, 6, 5, 4, 3, 2];
const CHECK_LETTERS: Record<string, { offset: number; letters: string }> = {
  S: { offset: 0, letters: 'JZIHGFEDCBA' },
  T: { offset: 4, letters: 'JZIHGFEDCBA' },
  F: { offset: 0, letters: 'XWUTRQPNMLK' },
  G: { offset: 4, letters: 'XWUTRQPNMLK' },
  M: { offset: 3, letters: 'XWUTRQPNJLK' },
};
const SHAPE = /^[STFGM]\d{7}[A-Z]$/;

export function normalizeNric(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

export function isValidNric(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;
  const v = normalizeNric(value);
  if (!SHAPE.test(v)) return false;
  const rule = CHECK_LETTERS[v[0]];
  const sum = WEIGHTS.reduce((acc, w, i) => acc + w * Number(v[i + 1]), rule.offset);
  return rule.letters[sum % 11] === v[8];
}

/** `S1234567D` → `S****567D`; anything malformed is fully starred. */
export function maskNric(value: string | null | undefined): string {
  if (!value) return '';
  const v = normalizeNric(value);
  if (v.length !== 9) return '*'.repeat(v.length);
  return `${v[0]}****${v.slice(5)}`;
}
