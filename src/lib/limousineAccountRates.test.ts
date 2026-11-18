import { describe, expect, it } from 'vitest';
import { emptyRateValues, type AdditionalCharge, type ChauffeurRates, type MalaysiaRates } from './limousineRates';
import { mergeAccountMasterAdditionalCharges, mergeAccountMasterChauffeurRates, mergeAccountMasterMalaysiaRates, mergeAccountMasterVehicleRates } from './limousineAccountRates';

describe('account master rate fallbacks', () => {
  it('uses custom vehicle fields and falls back to general for unset fields', () => {
    const general = [{ vehicleType: 'V-Class', values: { ...emptyRateValues(), transferRate: '85.00', midnightSurcharge: '25.00' } }];
    const master = [{ vehicleType: ' v-class ', values: { ...emptyRateValues(), transferRate: '100.00' } }];

    expect(mergeAccountMasterVehicleRates('V-Class', general, master)?.values).toMatchObject({
      transferRate: '100.00',
      midnightSurcharge: '25.00',
    });
  });

  it('uses custom chauffeur and Malaysia fields with General Rates fallback', () => {
    const generalChauffeur = { CHAUFFEUR_DAY: '45.00', CHAUFFEUR_NIGHT: '55.00', CHAUFFEUR_WEEKEND_PH: '80.00' } satisfies ChauffeurRates;
    const masterChauffeur = { CHAUFFEUR_DAY: '', CHAUFFEUR_NIGHT: '60.00', CHAUFFEUR_WEEKEND_PH: '' } satisfies ChauffeurRates;
    expect(mergeAccountMasterChauffeurRates(generalChauffeur, masterChauffeur)).toEqual({
      CHAUFFEUR_DAY: '45.00', CHAUFFEUR_NIGHT: '60.00', CHAUFFEUR_WEEKEND_PH: '80.00',
    });

    const generalMalaysia = {
      JOHOR_BAHRU: { minHours: '6', rate: '105.00' },
      MALACCA: { minHours: '10', rate: '105.00' },
      KUALA_LUMPUR: { minHours: '16', rate: '105.00' },
      OTHERS: { minHours: '', rate: '105.00' },
    } satisfies MalaysiaRates;
    const masterMalaysia = {
      ...generalMalaysia,
      JOHOR_BAHRU: { minHours: '', rate: '' },
      MALACCA: { minHours: '12', rate: '' },
    };
    expect(mergeAccountMasterMalaysiaRates(generalMalaysia, masterMalaysia)).toMatchObject({
      JOHOR_BAHRU: { minHours: '6', rate: '105.00' },
      MALACCA: { minHours: '12', rate: '105.00' },
    });
  });

  it('uses a custom coded additional charge and falls back for missing overrides', () => {
    const general = [
      { id: 'one', code: 'BOOSTER_SEAT', item: 'Booster seat', charge: '20.00', description: 'Global' },
      { id: 'two', code: 'BABY_SEAT', item: 'Baby seat', charge: '25.00', description: '' },
    ] satisfies AdditionalCharge[];
    expect(mergeAccountMasterAdditionalCharges(general, [
      { code: 'BOOSTER_SEAT', charge: '30.00', description: 'Custom' },
    ])).toEqual([
      { ...general[0], charge: '30.00', description: 'Custom' },
      general[1],
    ]);
  });
});
