// Quotation reference generator shared by the staff, legacy /q portal and
// vendor-portal release paths: Q-yyMMdd-XXXX (4 random hex chars).
import { randomBytes } from 'node:crypto';
import { todaySg } from '@/lib/sgTime';

export function generateQuotationRef(now: Date = new Date()): string {
  // yyMMdd of the Singapore day — the ref must match the date ops files it under.
  const yymmdd = todaySg(now).slice(2).replace(/-/g, '');
  return `Q-${yymmdd}-${randomBytes(2).toString('hex').toUpperCase()}`;
}
