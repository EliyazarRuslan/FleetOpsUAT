/** Limousine ride charges — line items per job (fc_limousine_job_charges).
 *  Amounts are SGD DECIMAL(12,2), carried as "123.45" strings on the wire and
 *  summed in integer cents so totals never pick up float error. */

export const CHARGE_TYPES = ['BASE_FARE', 'CHAUFFEUR', 'ADDITIONAL_ITEM', 'ADDITIONAL_HOURS', 'WAITING_TIME', 'MIDNIGHT_SURCHARGE', 'EXTRA_STOP', 'PARKING', 'ERP_TOLL', 'OTHER', 'DISCOUNT'] as const;
export type ChargeType = (typeof CHARGE_TYPES)[number];
/** A DISCOUNT line is stored as a positive amount and deducted from the total. */
export const DEDUCTED_CHARGE_TYPES: readonly ChargeType[] = ['DISCOUNT'];
export const CHARGE_TYPE_LABEL: Record<ChargeType, string> = {
  DISCOUNT: 'Discount',
  BASE_FARE: 'Base fare',
  CHAUFFEUR: 'Chauffeur',
  ADDITIONAL_ITEM: 'Additional item',
  ADDITIONAL_HOURS: 'Additional hours',
  WAITING_TIME: 'Waiting time',
  MIDNIGHT_SURCHARGE: 'Midnight surcharge',
  EXTRA_STOP: 'Extra stop',
  PARKING: 'Parking',
  ERP_TOLL: 'ERP / toll',
  OTHER: 'Other',
};

export const MAX_CHARGE_LINES = 30;
/** Multi-line (e.g. one chauffeur time span per line). */
export const CHARGE_DESCRIPTION_MAX = 2000;
/** Non-negative SGD, up to 2 decimals; 8 integer digits keeps line × count inside DECIMAL(12,2). */
export const CHARGE_AMOUNT_RE = /^\d{1,8}(\.\d{1,2})?$/;

export interface ChargeLine {
  chargeType: ChargeType;
  description: string;
  /** "123.45" */
  amount: string;
}

/** Job cancellation: the share of the job's charges still billed. */
export const CANCELLATION_PERCENTS = [0, 50, 100] as const;
export type CancellationPercent = (typeof CANCELLATION_PERCENTS)[number];

/** The cancellation charge — `percent` of the total, rounded to the cent (half up). */
export function cancellationCents(totalCents: number, percent: CancellationPercent): number {
  return Math.round((totalCents * percent) / 100);
}

/** "12.5" → 1250 cents; null when not a valid amount. */
export function amountToCents(amount: string): number | null {
  const v = amount.trim();
  if (!CHARGE_AMOUNT_RE.test(v)) return null;
  const [whole, frac = ''] = v.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/** A line's signed value in cents: a deducted type (Discount) counts negative.
 *  null when the amount is not valid. */
export function lineCents(l: { amount: string; chargeType?: string }): number | null {
  const cents = amountToCents(l.amount);
  return cents === null ? null : DEDUCTED_CHARGE_TYPES.includes(l.chargeType as ChargeType) ? -cents : cents;
}

/** Sum of the valid lines, in cents (Discount lines deducted). */
export function totalCents(lines: readonly { amount: string; chargeType?: string }[]): number {
  return lines.reduce((sum, l) => sum + (lineCents(l) ?? 0), 0);
}

/** 123450 → "S$1,234.50" */
export function formatSgd(cents: number): string {
  const whole = Math.floor(Math.abs(cents) / 100).toLocaleString('en-SG');
  return `${cents < 0 ? '-' : ''}S$${whole}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;
}

/** A line is complete when its amount is valid and an "Other" line says what it is. */
export function isChargeLineReady(l: ChargeLine): boolean {
  return amountToCents(l.amount) !== null && (l.chargeType !== 'OTHER' || l.description.trim().length > 0);
}
