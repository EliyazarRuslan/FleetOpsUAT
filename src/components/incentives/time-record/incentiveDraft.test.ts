import { describe, expect, it } from 'vitest';
import { duplicateTypes, typeOptionsFor } from './incentiveDraft';

describe('duplicateTypes', () => {
  it('finds types picked more than once, ignoring case, spaces and blanks', () => {
    expect(duplicateTypes(['KPI $50', ' kpi $50 ', '', '', 'OT Trip'])).toEqual(['KPI $50']);
  });
  it('is empty when every type is unique', () => {
    expect(duplicateTypes(['A', 'B', ''])).toEqual([]);
  });
});

describe('typeOptionsFor', () => {
  const catalogue = ['A', 'B', 'C'];
  it('drops types already used on other rows but keeps this row’s own', () => {
    expect(typeOptionsFor(catalogue, ['A', 'b', 'C'], 0)).toEqual(['A']);
  });
  it('keeps a saved custom type that is outside the catalogue', () => {
    expect(typeOptionsFor(catalogue, ['Legacy', 'A'], 0)).toEqual(['B', 'C', 'Legacy']);
  });
});
