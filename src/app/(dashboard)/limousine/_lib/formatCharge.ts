import { fmtMoney } from '@/lib/format/number';

/** Dashboard only. Invoice descriptions and audit summaries use limousineCharges.formatSgd. */
export function formatCharge(cents: number): string {
  return fmtMoney(cents / 100);
}
