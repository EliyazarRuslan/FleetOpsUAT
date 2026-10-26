// Rate card editing rules shared by the store, the API and the Settings
// section (spec 2026-10-26 §2 decision 2, §5). Rates are pre-GST dollars;
// null = "price needed".
import type { RateCategory, RatePriceTable, RateRow, RateUnit } from './engineTypes';
import { RATE_CATEGORIES } from './types';

export const RATE_MAX = 100000;

/** Non-negative, at most 2 dp (tolerating float noise), ≤ RATE_MAX. */
export function isValidRate(n: number): boolean {
  if (!Number.isFinite(n) || n < 0 || n > RATE_MAX) return false;
  return Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
}

export type RateInput = { ok: true; rate: number | null } | { ok: false };

/** Text field → rate. Blank means "price needed". */
export function parseRateInput(text: string): RateInput {
  const t = text.trim();
  if (t === '') return { ok: true, rate: null };
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { ok: false };
  const n = Number(t);
  return isValidRate(n) ? { ok: true, rate: n } : { ok: false };
}

export const CATEGORY_LABELS: Record<RateCategory, string> = {
  BODYWORK: 'Bodywork',
  STICKER: 'Logo stickers',
  FUEL: 'Fuel & charging',
  MILEAGE: 'Mileage',
  CLEANING: 'Cleaning',
  KEYS: 'Keys',
  ACCESSORY: 'Accessories',
  OTHER: 'Other',
};

export const UNIT_LABELS: Record<RateUnit, string> = {
  PANEL: 'per panel',
  WHOLE_CAR: 'whole car',
  EIGHTH: 'per 1/8 tank',
  PCT: 'per % battery',
  KM: 'per km',
  EACH: 'each',
  FLAT: 'flat',
  BAND: 'per band',
};

export const PRICE_TABLE_LABELS: Record<RatePriceTable, string> = {
  ASIAN: 'Japanese / Asian',
  CONTINENTAL: 'Continental',
  ANY: 'All vehicles',
};

/** 0.09 → "9%", 0.075 → "7.5%". */
export const formatGstPercent = (rate: number): string => `${Math.round(rate * 10000) / 100}%`;

/** Stored rate → editor text ("" = price needed). */
export const rateInputText = (rate: number | null): string => (rate == null ? '' : rate.toFixed(2));

export interface RateGroup {
  category: RateCategory;
  rates: RateRow[];
}

/** Rows grouped in vocabulary order, sorted by `sort` within a group. */
export function groupRatesByCategory(rates: readonly RateRow[]): RateGroup[] {
  return RATE_CATEGORIES
    .map((category) => ({
      category,
      rates: rates.filter((r) => r.category === category).sort((a, b) => a.sort - b.sort),
    }))
    .filter((g) => g.rates.length > 0);
}
