import { describe, expect, it } from 'vitest';
import { cceToOptions, namesToOptions, vehicleTypesToOptions } from './lookups';

describe('namesToOptions', () => {
  it('trims, drops blanks and case-insensitive duplicates, keeps order', () => {
    expect(namesToOptions([' DPS Pandan ', '', null, 'dps pandan', 'Kah Motor'])).toEqual([
      { value: 'DPS Pandan', label: 'DPS Pandan' },
      { value: 'Kah Motor', label: 'Kah Motor' },
    ]);
  });
});

describe('cceToOptions', () => {
  it('stores the CCE code (what fleet and accident records hold) and shows the name', () => {
    expect(cceToOptions([
      { fullName: 'Alice Hung', cce: 'ALICEHUNGYN' },
      { fullName: '  Rick Teng ', cce: ' RICKTENGLJ ' },
      { fullName: 'No Code Person', cce: null },
      { fullName: 'Alice Hung', cce: 'ALICEHUNGYN' },
    ])).toEqual([
      { value: 'ALICEHUNGYN', label: 'Alice Hung', hint: 'ALICEHUNGYN' },
      { value: 'RICKTENGLJ', label: 'Rick Teng', hint: 'RICKTENGLJ' },
    ]);
  });

  it('falls back to the code as the label when the name is blank', () => {
    expect(cceToOptions([{ fullName: '', cce: 'EFFENDY' }])).toEqual([{ value: 'EFFENDY', label: 'EFFENDY', hint: 'EFFENDY' }]);
  });
});

describe('vehicleTypesToOptions', () => {
  it('offers the recorded types, drops Unknown and keeps known hints', () => {
    expect(vehicleTypesToOptions([{ value: 'PV', count: 9 }, { value: 'Panel Van', count: 2 }, { value: 'Unknown', count: 4 }])).toEqual([
      { value: 'PV', label: 'PV', hint: 'Passenger vehicle' },
      { value: 'Panel Van', label: 'Panel Van', hint: undefined },
    ]);
  });
});
