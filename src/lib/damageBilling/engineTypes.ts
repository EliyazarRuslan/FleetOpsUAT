// Engine-side types for the pure pricing engine (spec 2026-10-26 §6). The
// vocabularies live in ./types (they also feed the DB CHECK lists).
import type { PriceTable, RateCategory, RatePriceTable, RateUnit } from './types';

export { LINE_KINDS, PRICE_TABLES, RATE_CATEGORIES, RATE_UNITS } from './types';
export type { LineKind, PriceTable, RateCategory, RatePriceTable, RateUnit } from './types';

/** One rate card row. `rate` is pre-GST dollars; null = "price needed". */
export interface RateRow {
  code: string;
  category: RateCategory;
  priceTable: RatePriceTable;
  label: string;
  unit: RateUnit;
  rate: number | null;
  bandMin?: number;
  bandMax?: number;
  sort: number;
  /** Inactive rows are ignored by the engine (treated as missing → price needed). */
  active?: boolean;
}

/** Rate codes the engine looks up. Body codes are suffixed with the price table. */
export const RATE_CODES = {
  bodyScratch: (t: PriceTable) => `BODY_SCRATCH_${t}`,
  bodyDent: (t: PriceTable) => `BODY_DENT_${t}`,
  wholeCarScratch: (t: PriceTable) => `BODY_WHOLE_SCRATCH_${t}`,
  wholeCarDent: (t: PriceTable) => `BODY_WHOLE_DENT_${t}`,
  /** ASIAN only — Continental panel beating is a workshop quote. */
  panelBeatingAsian: 'BODY_PANEL_BEATING_ASIAN',
  fuelEighth: 'FUEL_EIGHTH',
  fuelSurcharge: 'FUEL_SURCHARGE',
  evPct: 'EV_PCT',
  mileageKm: 'MILEAGE_KM',
  cleaning: 'CLEANING',
  warningLights: 'WARNING_LIGHTS',
} as const;

/**
 * Close-voucher checklist item key (form_data, spec §3) → rate code.
 * The engine accepts either the voucher key or the rate code itself.
 */
export const MISSING_ITEM_RATE_CODES: Readonly<Record<string, string>> = {
  remoteKeySet: 'KEY_REMOTE_SET',
  digitalCard: 'KEY_DIGITAL_CARD',
  spareTyre: 'ACC_SPARE_TYRE',
  carJackTools: 'ACC_CAR_JACK_TOOLS',
  breakdownSign: 'ACC_BREAKDOWN_SIGN',
  floorMats: 'ACC_FLOOR_MATS',
};
