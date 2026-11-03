import { describe, expect, it } from 'vitest';
import { CLAIM_TYPE_OPTIONS, claimTypeLabel } from './accidentCases';

describe('claimTypeLabel', () => {
  it('spells out known claim codes in sentence case', () => {
    expect(claimTypeLabel('OD')).toBe('Own damage');
    expect(claimTypeLabel('TP')).toBe('Third party');
    expect(claimTypeLabel('MS')).toBe('Mutual settlement');
    expect(claimTypeLabel('WS')).toBe('Windscreen');
  });

  it('matches codes regardless of case and padding', () => {
    expect(claimTypeLabel(' od ')).toBe('Own damage');
  });

  it('shows unknown values as stored and blanks as empty', () => {
    expect(claimTypeLabel('OD/TP')).toBe('OD/TP');
    expect(claimTypeLabel(null)).toBe('');
    expect(claimTypeLabel('  ')).toBe('');
  });
});

describe('CLAIM_TYPE_OPTIONS', () => {
  it('stores the code and shows the spelled-out name', () => {
    expect(CLAIM_TYPE_OPTIONS[0]).toEqual({ value: 'OD', label: 'Own damage' });
    expect(CLAIM_TYPE_OPTIONS.map((o) => o.value)).toEqual(['OD', 'TP', 'R', 'RO', 'MS', 'WS', 'NR', 'NC']);
  });
});
