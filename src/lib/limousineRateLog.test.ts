import { describe, expect, it } from 'vitest';
import { diffCells, diffMalaysia, diffMatrix, matchesRateLogSearch, rateLogSearchTokens, rateValueText } from './limousineRateLog';
import { emptyRateValues, RATE_FIELDS, type MalaysiaRates } from './limousineRates';
import { SUBCON_RATE_FIELDS } from './limousineSubconRates';

const prefix = ['General Rates', 'Normal Period'];
const row = (vehicleType: string, values: Record<string, string>) => ({ vehicleType, values: { ...emptyRateValues(), ...values } });

describe('rateValueText', () => {
  it('formats money, hours and blanks', () => {
    expect(rateValueText('100', 'money')).toBe('S$100.00');
    expect(rateValueText('3', 'hours')).toBe('3 hrs');
    expect(rateValueText('1', 'hours')).toBe('1 hr');
    expect(rateValueText('', 'money')).toBe('');
    expect(rateValueText(' Child seat ', 'text')).toBe('Child seat');
  });
});

describe('diffMatrix — General Rates (only the rows sent)', () => {
  const before = [row('44-Seater', { transferRate: '120.00', disposalHourlyRate: '90.00' }), row('S-Class', { transferRate: '200.00' })];

  it('names each changed cell by its item path, with before and after', () => {
    const changes = diffMatrix(prefix, before, [row('44-Seater', { transferRate: '135', disposalHourlyRate: '90' })], RATE_FIELDS, { complete: false });
    expect(changes).toEqual([{ path: 'General Rates - Normal Period - 44-Seater - Transfer Standard', oldValue: 'S$120.00', newValue: 'S$135.00' }]);
  });

  it('a new vehicle row logs its cells as added; an all-blank row as removed', () => {
    expect(diffMatrix(prefix, before, [row('V-Class', { transferRate: '150' })], RATE_FIELDS, { complete: false }))
      .toEqual([{ path: 'General Rates - Normal Period - V-Class - Transfer Standard', oldValue: '', newValue: 'S$150.00' }]);
    expect(diffMatrix(prefix, before, [row('s-class', {})], RATE_FIELDS, { complete: false }))
      .toEqual([{ path: 'General Rates - Normal Period - s-class - Transfer Standard', oldValue: 'S$200.00', newValue: '' }]);
  });

  it('rows not sent are not treated as removed', () => {
    expect(diffMatrix(prefix, before, [], RATE_FIELDS, { complete: false })).toEqual([]);
  });
});

describe('diffMatrix — Subcon Rates (the whole sheet)', () => {
  it('a row missing from the new sheet is removed', () => {
    const subconRow = (v: string, transferRate: string) => ({ vehicleType: v, values: { transferRate } });
    const changes = diffMatrix(['Subcon Rates', 'Top Limo', 'Peak Period'], [subconRow('13-Seater', '80.00')], [], SUBCON_RATE_FIELDS, { complete: true });
    expect(changes).toEqual([{ path: 'Subcon Rates - Top Limo - Peak Period - 13-Seater - Transfer', oldValue: 'S$80.00', newValue: '' }]);
  });
});

describe('diffCells / diffMalaysia', () => {
  it('ignores equal numbers written differently', () => {
    expect(diffCells(['X'], { a: '100' }, { a: '100.00' }, [{ key: 'a', label: 'A', kind: 'money' }])).toEqual([]);
  });

  it('logs Malaysia cells per destination', () => {
    const blank = { minHours: '', rate: '' };
    const before = { JOHOR_BAHRU: { minHours: '5', rate: '80.00' }, MALACCA: blank, KUALA_LUMPUR: blank, OTHERS: blank } as MalaysiaRates;
    const after = { ...before, JOHOR_BAHRU: { minHours: '6', rate: '80' } } as MalaysiaRates;
    expect(diffMalaysia(['General Rates', 'Malaysia Disposal'], before, after))
      .toEqual([{ path: 'General Rates - Malaysia Disposal - Johor Bahru - Minimum booking', oldValue: '5 hrs', newValue: '6 hrs' }]);
  });
});

describe('search', () => {
  const path = 'General Rates - Normal Period - 44-Seater - Transfer Standard';

  it('matches loose wording — singular, spaces for dashes, any case', () => {
    const tokens = rateLogSearchTokens('General rate - Normal Period - 44 seater - Transfer standard');
    expect(tokens).toEqual(['general', 'rate', 'normal', 'period', '44', 'seater', 'transfer', 'standard']);
    expect(matchesRateLogSearch(path, tokens)).toBe(true);
  });

  it('every word must match', () => {
    expect(matchesRateLogSearch(path, rateLogSearchTokens('peak 44 seater'))).toBe(false);
    expect(matchesRateLogSearch(path, rateLogSearchTokens(''))).toBe(true);
  });

  it('search words carry no LIKE wildcards', () => {
    expect(rateLogSearchTokens("50% off_[x] ' or 1=1")).toEqual(['50', 'off', 'x', 'or', '1']);
  });
});
