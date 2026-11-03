/**
 * Accident cost lines (spec 2026-10-23 §3.2). Money is DECIMAL(12,2) SGD,
 * never cents: amounts travel as normalised decimal strings ("1200.50") and
 * are summed by SQL, so no float ever touches a stored value.
 */
import { z } from 'zod';
import { COST_CLAIM_TYPES, COST_PAYERS, COST_TYPES } from './vocabulary';

const MONEY = /^\d{1,10}(\.\d{1,2})?$/;

/** "$1,234.5" / 1234.5 → "1234.50"; anything else (prose, negative, > 2 dp) → null. */
export function parseMoney(value: string | number | null | undefined): string | null {
  if (value == null) return null;
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : value.trim().replace(/^\$/, '').replace(/,/g, '');
  if (!MONEY.test(text)) return null;
  const [whole, frac = ''] = text.split('.');
  return `${BigInt(whole).toString()}.${frac.padEnd(2, '0')}`;
}

const money = z.union([z.string().max(20), z.number()])
  .transform((v, ctx) => {
    const parsed = parseMoney(v);
    if (parsed === null) {
      ctx.addIssue({ code: 'custom', message: 'Enter an amount in SGD with at most 2 decimals' });
      return z.NEVER;
    }
    return parsed;
  });

const optionalText = (max: number) => z.string().trim().max(max).optional();

export const costInputSchema = z.strictObject({
  costType: z.enum(COST_TYPES),
  claimType: z.enum(COST_CLAIM_TYPES),
  payer: z.enum(COST_PAYERS),
  amount: money,
  invoiceNo: optionalText(100),
  note: optionalText(500),
});
export type CostInput = z.infer<typeof costInputSchema>;
/** What callers may send (amount as text or number). */
export type CostInputRaw = z.input<typeof costInputSchema>;

export const costPatchSchema = costInputSchema.partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type CostPatch = z.infer<typeof costPatchSchema>;
export type CostPatchRaw = z.input<typeof costPatchSchema>;

/** Pre-module excess columns, shown read-only as legacy lines. */
const LEGACY_EXCESS: ReadonlyArray<[column: string, label: string]> = [
  ['excess_amount', 'Excess (legacy)'],
  ['tm_excess', 'TM excess'],
  ['customer_od_excess', 'Customer OD excess'],
  ['customer_tp_excess', 'Customer TP excess'],
  ['mx_acc_excess_customer', 'MX accident excess (customer)'],
  ['mx_od_excess', 'MX OD excess'],
  ['mx_tp_excess', 'MX TP excess'],
  ['malaysia_excess', 'Malaysia excess'],
  ['windscreen_excess', 'Windscreen excess'],
];
export const LEGACY_EXCESS_COLUMNS: readonly string[] = LEGACY_EXCESS.map(([c]) => c);

export interface LegacyExcessLine {
  column: string;
  label: string;
  text: string;
  /** Only when the stored text is a plain amount; prose stays text-only. */
  amount: string | null;
}

export function legacyExcessLines(row: Record<string, unknown>): LegacyExcessLine[] {
  return LEGACY_EXCESS.flatMap(([column, label]) => {
    const raw = row[column];
    if (raw == null || String(raw).trim() === '') return [];
    const text = String(raw).trim();
    return [{ column, label, text, amount: parseMoney(typeof raw === 'number' ? raw : text) }];
  });
}
