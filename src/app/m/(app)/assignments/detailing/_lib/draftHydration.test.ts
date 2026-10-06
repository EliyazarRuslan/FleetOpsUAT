import { describe, it, expect } from 'vitest';
import { hydrateDraft } from './draftHydration';

describe('hydrateDraft', () => {
  it('restores VEP numbers and expense forVehicle', () => {
    const out = hydrateDraft({
      vepNumber: 'VEP123',
      replacementVepNumber: 'VEP999',
      replacementFuelType: 'DIESEL',
      expensesJson: JSON.stringify([
        { type: 'Petrol', amount: '30.99', billable: 'YES', ccrClaim: 'NO', photoUrls: [], forVehicle: 'REPLACEMENT' },
        { type: 'ERP', amount: '4', billable: 'NO', ccrClaim: 'YES', photoUrls: [], forVehicle: 'bogus' },
        { type: 'Car Park', amount: '2', billable: 'NO', ccrClaim: 'NO', photoUrls: [] },
      ]),
    });
    expect(out.vepNumber).toBe('VEP123');
    expect(out.replacementVepNumber).toBe('VEP999');
    // Fleet-sourced, never restored from a draft.
    expect(out).not.toHaveProperty('replacementFuelType');
    expect(out.expenses?.map((r) => r.forVehicle)).toEqual(['REPLACEMENT', '', '']);
  });

  it('restores Action Taken from a saved draft', () => {
    expect(hydrateDraft({ actionTaken: 'Jump started, battery replaced' }).actionTaken).toBe('Jump started, battery replaced');
    expect(hydrateDraft({ actionTaken: 42 })).not.toHaveProperty('actionTaken');
  });
});

describe('hydrateDraft — detail-count reason', () => {
  it('restores the reason from a saved draft', () => {
    expect(hydrateDraft({ numberOfDetail: '3', detailReason: '3 sub jobs done' })).toMatchObject({ numberOfDetail: '3', detailReason: '3 sub jobs done' });
    expect(hydrateDraft({ detailReason: 7 })).not.toHaveProperty('detailReason');
  });
});
