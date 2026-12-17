import { fmtMoneyShort } from '@/lib/format/number';
import { amountToCents } from '@/lib/limousineCharges';
import type { RateField } from '@/lib/limousineRates';

/** A rate column's kind: SGD amount or whole hours (General and Subcon Rates). */
export type RateKind = Pick<RateField, 'kind'>;

/** A rate cell as read: "SGD 95" / "SGD 12.50" / "3 hrs" / "—". */
export function cellText(field: RateKind, v: string): string {
  if (field.kind === 'hours') return v.trim() ? `${v.trim()} hr${v.trim() === '1' ? '' : 's'}` : '—';
  const cents = amountToCents(v);
  if (cents === null) return '—';
  return fmtMoneyShort(cents / 100);
}
