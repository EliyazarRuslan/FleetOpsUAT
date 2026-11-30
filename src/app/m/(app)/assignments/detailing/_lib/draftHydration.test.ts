import { describe, it, expect } from 'vitest';
import { expensesForForm, hydrateDraft } from './draftHydration';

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

  it('restores the vehicle outcome only when it is a known value', () => {
    expect(hydrateDraft({ vehicleOutcome: 'WORKSHOP' }).vehicleOutcome).toBe('WORKSHOP');
    expect(hydrateDraft({ vehicleOutcome: 'RETURNED' }).vehicleOutcome).toBe('RETURNED');
    expect(hydrateDraft({ vehicleOutcome: 'LOST' })).not.toHaveProperty('vehicleOutcome');
    expect(hydrateDraft({ vehicleOutcome: '' })).not.toHaveProperty('vehicleOutcome');
    expect(hydrateDraft({ vehicleOutcome: 'OUTSOURCED' }).vehicleOutcome).toBe('OUTSOURCED');
    expect(hydrateDraft({ workshopName: 'MV Changi' }).workshopName).toBe('MV Changi');
    expect(hydrateDraft({ towVendor: 'ABC Towing' }).towVendor).toBe('ABC Towing');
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

describe('expensesForForm', () => {
  const filed = [{
    type: 'Petrol', amount: 50, billableToCustomer: true, ccrClaim: false,
    forVehicle: 'REPLACEMENT' as const, vehicleNumber: 'SMD6240J', photoUrls: ['/uploads/r.jpg'],
  }];

  it("shows a filed visit's expenses when the draft has none (completed job reopened)", () => {
    expect(expensesForForm(undefined, filed)).toEqual([
      { type: 'Petrol', amount: '50.00', billable: 'YES', ccrClaim: 'NO', photoUrls: ['/uploads/r.jpg'], forVehicle: 'REPLACEMENT' },
    ]);
    expect(expensesForForm([], filed)).toHaveLength(1);
  });

  it("keeps the draft's own rows while the visit is still being filled", () => {
    const draft = [{ type: 'Toll', amount: '3.00', billable: '' as const, ccrClaim: '' as const, photoUrls: [], forVehicle: '' as const }];
    expect(expensesForForm(draft, filed)).toBe(draft);
    expect(expensesForForm(undefined, undefined)).toEqual([]);
  });
});

describe('hydrateDraft — outsourced type', () => {
  it('restores a known type and drops anything else', () => {
    expect(hydrateDraft({ outsourceType: 'BATTERY' }).outsourceType).toBe('BATTERY');
    expect(hydrateDraft({ outsourceType: 'x' })).not.toHaveProperty('outsourceType');
  });
});
