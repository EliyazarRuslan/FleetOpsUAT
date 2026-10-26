// Seed rate card — price list 2026-10-23, pre-GST (spec 2026-10-26 §2, §5).
// `rate: null` = "price needed" until ops fills it in Settings. Continental
// panel beating has no row on purpose: it is always a workshop quote.
import type { RateCategory, RatePriceTable, RateRow, RateUnit } from './engineTypes';

type Seed = [code: string, category: RateCategory, priceTable: RatePriceTable, label: string, unit: RateUnit, rate: number | null, band?: [number, number]];

const SEEDS: readonly Seed[] = [
  ['BODY_SCRATCH_ASIAN', 'BODYWORK', 'ASIAN', 'Scratch repair (Japanese/Asian/Van/Lorry)', 'PANEL', 225],
  ['BODY_DENT_ASIAN', 'BODYWORK', 'ASIAN', 'Dent repair (Japanese/Asian/Van/Lorry)', 'PANEL', 270],
  ['BODY_WHOLE_SCRATCH_ASIAN', 'BODYWORK', 'ASIAN', 'Whole car scratch (Japanese/Asian/Van/Lorry)', 'WHOLE_CAR', 1320],
  ['BODY_WHOLE_DENT_ASIAN', 'BODYWORK', 'ASIAN', 'Whole car dent (Japanese/Asian/Van/Lorry)', 'WHOLE_CAR', 1470],
  ['BODY_PANEL_BEATING_ASIAN', 'BODYWORK', 'ASIAN', 'Panel beating, if required (Japanese/Asian/Van/Lorry)', 'PANEL', 50],
  ['BODY_SCRATCH_CONTINENTAL', 'BODYWORK', 'CONTINENTAL', 'Scratch repair (Continental)', 'PANEL', 300],
  ['BODY_DENT_CONTINENTAL', 'BODYWORK', 'CONTINENTAL', 'Dent repair (Continental)', 'PANEL', 345],
  ['BODY_WHOLE_SCRATCH_CONTINENTAL', 'BODYWORK', 'CONTINENTAL', 'Whole car scratch (Continental)', 'WHOLE_CAR', 1845],
  ['BODY_WHOLE_DENT_CONTINENTAL', 'BODYWORK', 'CONTINENTAL', 'Whole car dent (Continental)', 'WHOLE_CAR', 2070],
  ['STICKER_BAND_1_2', 'STICKER', 'ANY', 'Logo sticker removal (1–2 panels)', 'BAND', 50, [1, 2]],
  ['STICKER_BAND_3_4', 'STICKER', 'ANY', 'Logo sticker removal (3–4 panels)', 'BAND', 100, [3, 4]],
  ['STICKER_BAND_5_6', 'STICKER', 'ANY', 'Logo sticker removal (5–6 panels)', 'BAND', 200, [5, 6]],
  ['FUEL_EIGHTH', 'FUEL', 'ANY', 'Fuel top-up (per 1/8 tank)', 'EIGHTH', null],
  ['FUEL_SURCHARGE', 'FUEL', 'ANY', 'Refuelling surcharge', 'FLAT', 25],
  ['EV_PCT', 'FUEL', 'ANY', 'EV recharge (per % battery)', 'PCT', null],
  ['MILEAGE_KM', 'MILEAGE', 'ANY', 'Excess mileage (per km)', 'KM', null],
  ['CLEANING', 'CLEANING', 'ANY', 'Cleaning', 'FLAT', null],
  ['KEY_REMOTE_SET', 'KEYS', 'ANY', 'Remote key set', 'EACH', null],
  ['KEY_DIGITAL_CARD', 'KEYS', 'ANY', 'Digital card', 'EACH', null],
  ['ACC_SPARE_TYRE', 'ACCESSORY', 'ANY', 'Spare tyre', 'EACH', null],
  ['ACC_CAR_JACK_TOOLS', 'ACCESSORY', 'ANY', 'Car jack & tools', 'EACH', null],
  ['ACC_BREAKDOWN_SIGN', 'ACCESSORY', 'ANY', 'Breakdown sign', 'EACH', null],
  ['ACC_FLOOR_MATS', 'ACCESSORY', 'ANY', 'Floor mats', 'EACH', null],
  ['WARNING_LIGHTS', 'OTHER', 'ANY', 'Warning lights diagnosis', 'FLAT', null],
];

export const DEFAULT_RATES: readonly RateRow[] = SEEDS.map(([code, category, priceTable, label, unit, rate, band], i) => ({
  code, category, priceTable, label, unit, rate,
  ...(band ? { bandMin: band[0], bandMax: band[1] } : {}),
  sort: (i + 1) * 10,
}));
