import { describe, expect, it } from 'vitest';
import { DEFAULT_RATES } from './defaultRates';
import { MISSING_ITEM_RATE_CODES, RATE_CATEGORIES, RATE_UNITS } from './engineTypes';

const rate = (code: string) => DEFAULT_RATES.find((r) => r.code === code)?.rate;

describe('DEFAULT_RATES (price list 2026-10-23, pre-GST)', () => {
  it('codes are unique and vocabularies valid', () => {
    expect(new Set(DEFAULT_RATES.map((r) => r.code)).size).toBe(DEFAULT_RATES.length);
    for (const r of DEFAULT_RATES) {
      expect(RATE_CATEGORIES).toContain(r.category);
      expect(RATE_UNITS).toContain(r.unit);
      expect(r.rate === null || (Number.isFinite(r.rate) && r.rate >= 0)).toBe(true);
    }
  });
  it('sort is unique and ascending in declaration order', () => {
    const sorts = DEFAULT_RATES.map((r) => r.sort);
    expect([...sorts].sort((a, b) => a - b)).toEqual(sorts);
    expect(new Set(sorts).size).toBe(sorts.length);
  });
  it.each([
    ['BODY_SCRATCH_ASIAN', 225], ['BODY_DENT_ASIAN', 270], ['BODY_WHOLE_SCRATCH_ASIAN', 1320],
    ['BODY_WHOLE_DENT_ASIAN', 1470], ['BODY_PANEL_BEATING_ASIAN', 50],
    ['BODY_SCRATCH_CONTINENTAL', 300], ['BODY_DENT_CONTINENTAL', 345],
    ['BODY_WHOLE_SCRATCH_CONTINENTAL', 1845], ['BODY_WHOLE_DENT_CONTINENTAL', 2070],
    ['FUEL_SURCHARGE', 25],
  ])('%s = $%d', (code, amount) => {
    expect(rate(code)).toBe(amount);
  });
  it('no Continental panel-beating rate (workshop quote)', () => {
    expect(DEFAULT_RATES.some((r) => r.code.includes('PANEL_BEATING') && r.priceTable === 'CONTINENTAL')).toBe(false);
  });
  it('sticker bands 1–2 $50, 3–4 $100, 5–6 $200', () => {
    const bands = DEFAULT_RATES.filter((r) => r.category === 'STICKER').map((r) => [r.bandMin, r.bandMax, r.rate]);
    expect(bands).toEqual([[1, 2, 50], [3, 4, 100], [5, 6, 200]]);
  });
  it.each(['FUEL_EIGHTH', 'EV_PCT', 'MILEAGE_KM', 'CLEANING', 'WARNING_LIGHTS', ...Object.values(MISSING_ITEM_RATE_CODES)])(
    '%s is seeded with no rate',
    (code) => {
      expect(DEFAULT_RATES.find((r) => r.code === code)).toBeDefined();
      expect(rate(code)).toBeNull();
    },
  );
});
