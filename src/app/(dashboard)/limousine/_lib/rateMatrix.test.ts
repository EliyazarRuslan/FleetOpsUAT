import { describe, expect, it } from 'vitest';
import { emptyRateValues, type RateValues } from '@/lib/limousineRates';
import {
  buildMatrixRows, changedMatrixRows, cleanModelName, isDuplicateModel, matrixValid, matrixValuesOf, newModelValid, withoutDraftRow,
} from './rateMatrix';

const values = (patch: Partial<RateValues>): RateValues => ({ ...emptyRateValues(), ...patch });

describe('buildMatrixRows', () => {
  it('lists every vehicle type, adds leftover rates once, and sorts by name', () => {
    const rows = buildMatrixRows(
      [{ id: 'o2', name: 'Vellfire' }, { id: 'o1', name: 'alphard' }],
      [
        { vehicleType: 'Alphard', values: values({ transferRate: '95' }) },
        { vehicleType: 'Old Bus', values: values({ transferRate: '50' }) },
        { vehicleType: 'old  bus', values: values({ transferRate: '60' }) },
      ],
    );
    expect(rows.map((r) => [r.name, r.optionId])).toEqual([['alphard', 'o1'], ['Old Bus', null], ['Vellfire', 'o2']]);
    expect(rows[0].saved.transferRate).toBe('95');
    expect(rows[2].saved).toEqual(emptyRateValues());
  });
});

describe('draft helpers', () => {
  const rows = buildMatrixRows([{ id: 'o1', name: 'Alphard' }], [{ vehicleType: 'Alphard', values: values({ transferRate: '95' }) }]);

  it('finds changed rows, ignoring whitespace-only edits', () => {
    expect(changedMatrixRows(rows, { alphard: values({ transferRate: ' 95 ' }) })).toEqual([]);
    expect(changedMatrixRows(rows, { alphard: values({ transferRate: '99' }) })).toHaveLength(1);
  });
  it('reads edited values over saved ones and validates them', () => {
    expect(matrixValuesOf(rows[0], {}).transferRate).toBe('95');
    expect(matrixValid(rows, { alphard: values({ transferRate: 'abc' }) })).toBe(false);
    expect(matrixValid(rows, {})).toBe(true);
  });
  it('drops one row from the draft', () => {
    expect(withoutDraftRow({ alphard: values({}), vellfire: values({}) }, ' Alphard ')).toEqual({ vellfire: values({}) });
  });
});

describe('new vehicle model', () => {
  const rows = buildMatrixRows([{ id: 'o1', name: 'Alphard' }], []);
  it('cleans the name and spots duplicates', () => {
    expect(cleanModelName('  Toyota   Hiace ')).toBe('Toyota Hiace');
    expect(cleanModelName(undefined)).toBe('');
    expect(isDuplicateModel(rows, 'ALPHARD')).toBe(true);
    expect(isDuplicateModel(rows, '')).toBe(false);
  });
  it('needs a fresh name and valid values', () => {
    expect(newModelValid(null, 'Hiace', false)).toBe(false);
    expect(newModelValid({ values: emptyRateValues() }, '', false)).toBe(false);
    expect(newModelValid({ values: emptyRateValues() }, 'Hiace', true)).toBe(false);
    expect(newModelValid({ values: emptyRateValues() }, 'Hiace', false)).toBe(true);
  });
});
