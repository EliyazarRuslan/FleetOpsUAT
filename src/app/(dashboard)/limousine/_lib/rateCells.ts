import { amountToCents } from '@/lib/limousineCharges';
import type { RateField } from '@/lib/limousineRates';

/** A rate column's kind: SGD amount or whole hours (General and Subcon Rates). */
export type RateKind = Pick<RateField, 'kind'>;

const SGD_WHOLE = new Intl.NumberFormat('en-SG');

/** A rate cell as read: "S$95" / "S$12.50" / "3 hrs" / "—". */
export function cellText(field: RateKind, v: string): string {
  if (field.kind === 'hours') return v.trim() ? `${v.trim()} hr${v.trim() === '1' ? '' : 's'}` : '—';
  const cents = amountToCents(v);
  if (cents === null) return '—';
  return `S$${cents % 100 ? (cents / 100).toFixed(2) : SGD_WHOLE.format(cents / 100)}`;
}
