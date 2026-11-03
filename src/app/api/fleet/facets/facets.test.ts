import { describe, expect, it } from 'vitest';
import { cceFacets, servicingFacets, typeFacets } from './facets';

describe('typeFacets', () => {
  it('normalises, merges spellings and puts Unknown last', () => {
    expect(typeFacets([
      { value: 'PV', count: 5 }, { value: 'pv', count: 2 }, { value: null, count: 1 }, { value: '#N/A', count: 3 }, { value: 'CV', count: 9 },
    ])).toEqual([
      { value: 'CV', label: 'CV', count: 9 },
      { value: 'PV', label: 'PV', count: 7 },
      { value: 'Unknown', label: 'Unknown', count: 4 },
    ]);
  });
});

describe('servicingFacets', () => {
  it('trims levels and folds blanks into "none"', () => {
    expect(servicingFacets([{ value: '4.Overdue ', count: 2 }, { value: '', count: 1 }, { value: null, count: 4 }])).toEqual([
      { value: '4.Overdue', count: 2 },
      { value: '__none__', count: 5 },
    ]);
  });
});

describe('cceFacets', () => {
  it('folds placeholders into unassigned and merges case variants', () => {
    expect(cceFacets([{ value: 'ALICEHUNGYN', count: 3 }, { value: 'alicehungyn ', count: 1 }, { value: '#N/A', count: 2 }, { value: null, count: 1 }])).toEqual([
      { value: 'ALICEHUNGYN', count: 4 },
      { value: '__none__', count: 3 },
    ]);
  });
});
