import { describe, expect, it } from 'vitest';
import { agreementPlates, groupAgreements } from './agreementGroups';
import type { Agreement } from './types';

const row = (over: Partial<Agreement>): Agreement =>
  ({ agreement: 'A1', assetNum: null, assetRegistrationNo: null, ownDamageExcess: null, unitRate: null, ...over }) as Agreement;

describe('groupAgreements', () => {
  it('folds the header line and asset lines of one agreement into one group', () => {
    const groups = groupAgreements([
      row({ agreement: 'A1', ownDamageExcess: 2000, unitRate: 1900 }),
      row({ agreement: 'A1', assetNum: 'GBF1X', assetRegistrationNo: 'GBF1X', ownDamageExcess: 0, unitRate: 1900 }),
      row({ agreement: 'A1', assetNum: 'GBM2R', assetRegistrationNo: 'GBM2R', ownDamageExcess: 0, unitRate: 1900 }),
      row({ agreement: 'A2', assetNum: 'PD3T', unitRate: 2150 }),
    ]);
    expect(groups.map((g) => g.agreement)).toEqual(['A1', 'A2']);
    expect(groups[0].vehicles.map((v) => v.assetNum)).toEqual(['GBF1X', 'GBM2R']);
    expect(groups[1].vehicles.map((v) => v.assetNum)).toEqual(['PD3T']);
  });

  it('takes agreement terms from the header line, filling blanks from an asset line', () => {
    const [g] = groupAgreements([
      row({ agreement: 'A1', ownDamageExcess: 2000, unitRate: null }),
      row({ agreement: 'A1', assetNum: 'GBF1X', ownDamageExcess: 0, unitRate: 1900 }),
    ]);
    expect(g.terms.ownDamageExcess).toBe(2000);
    expect(g.terms.unitRate).toBe(1900);
  });

  it('drops repeated lines for the same vehicle', () => {
    const [g] = groupAgreements([
      row({ agreement: 'A1', assetNum: 'SNL753G' }),
      row({ agreement: 'A1', assetNum: 'SNL753G' }),
    ]);
    expect(g.vehicles).toHaveLength(1);
  });

  it('keeps an agreement that has only a header line, with no vehicles', () => {
    const [g] = groupAgreements([row({ agreement: 'A9', unitRate: 100 })]);
    expect(g.vehicles).toEqual([]);
    expect(g.terms.unitRate).toBe(100);
  });
});

describe('agreementPlates', () => {
  it('lists each vehicle by reg no, falling back to the vehicle number', () => {
    const [group] = groupAgreements([
      row({ agreement: 'A1' }),
      row({ agreement: 'A1', assetNum: 'GBF1X', assetRegistrationNo: 'SNC1A' }),
      row({ agreement: 'A1', assetNum: 'GBM2R' }),
    ]);
    expect(agreementPlates(group)).toBe('SNC1A, GBM2R');
  });
  it('is empty for an agreement without vehicles', () => {
    const [group] = groupAgreements([row({ agreement: 'A1' })]);
    expect(agreementPlates(group)).toBe('');
  });
});
