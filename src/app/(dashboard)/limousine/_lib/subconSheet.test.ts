import { describe, expect, it } from 'vitest';
import { emptyAccountMasterRateValues } from '@/lib/limousineAccountRates';
import { emptySubconRowValues, type SubconRateValues } from '@/lib/limousineSubconRates';
import {
  malaysiaHoursText, malaysiaHoursValid, subconChauffeur, subconModels, subconPeriodTab, subconRowOf, subconSheetValid,
  withSubconCell, withSubconChauffeur, withSubconMalaysia,
} from './subconSheet';

const { malaysia, chauffeur } = emptyAccountMasterRateValues();
const sheet = (): SubconRateValues => ({
  standard: [{ vehicleType: 'E-Class', values: { ...emptySubconRowValues(), arrivalRate: '65.00' } }],
  peak: [{ vehicleType: 'Alphard', values: emptySubconRowValues() }],
  malaysia,
  peakMalaysia: malaysia,
  chauffeur,
});

describe('subconSheet', () => {
  it('lists vehicle types and priced models once, sorted', () => {
    expect(subconModels(['e-class', 'Vellfire', 'E-Class'], sheet())).toEqual(['Alphard', 'e-class', 'E-Class', 'Vellfire']);
  });
  it('reads a model row case-insensitively, blank when unpriced', () => {
    expect(subconRowOf(sheet(), 'standard', 'e-class').arrivalRate).toBe('65.00');
    expect(subconRowOf(sheet(), 'peak', 'E-Class')).toEqual(emptySubconRowValues());
  });
  it('validates the whole sheet', () => {
    expect(subconSheetValid(sheet())).toBe(true);
    expect(subconSheetValid(withSubconCell(sheet(), 'peak', 'Alphard', 'transferRate', 'x'))).toBe(false);
    expect(subconSheetValid(withSubconMalaysia(sheet(), 'peak', 'JOHOR_BAHRU', 'minHours', '4.55'))).toBe(false);
    expect(subconSheetValid(withSubconChauffeur(sheet(), 'CHAUFFEUR_DAY', '1.234'))).toBe(false);
  });
  it('edits one cell, moving that model row last', () => {
    const next = withSubconCell(sheet(), 'standard', 'e-class', 'transferRate', '70');
    expect(next.standard).toEqual([{ vehicleType: 'e-class', values: { ...emptySubconRowValues(), arrivalRate: '65.00', transferRate: '70' } }]);
  });
  it('edits the period’s Malaysia table and the chauffeur rates', () => {
    const peak = withSubconMalaysia(sheet(), 'peak', 'JOHOR_BAHRU', 'rate', '90');
    expect(peak.peakMalaysia.JOHOR_BAHRU.rate).toBe('90');
    expect(peak.malaysia.JOHOR_BAHRU.rate).toBe('');
    expect(withSubconChauffeur({ ...sheet(), chauffeur: undefined as unknown as SubconRateValues['chauffeur'] }, 'CHAUFFEUR_DAY', '35').chauffeur.CHAUFFEUR_DAY).toBe('35');
  });
  it('labels periods and hours', () => {
    expect(subconPeriodTab('peak').malaysia).toBe('peakMalaysia');
    expect(malaysiaHoursText(' 1 ')).toBe('1 hr');
    expect(malaysiaHoursText('4.5')).toBe('4.5 hrs');
    expect(malaysiaHoursText('')).toBe('—');
    expect(malaysiaHoursValid('')).toBe(true);
    expect(subconChauffeur(sheet())).toEqual(chauffeur);
  });
});
