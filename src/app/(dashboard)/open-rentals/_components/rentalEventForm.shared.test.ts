import { describe, expect, it } from 'vitest';
import { EMPTY_FORM, isRentalFormDirty } from './rentalEventForm.shared';

describe('isRentalFormDirty', () => {
  it('is clean for the untouched form', () => {
    expect(isRentalFormDirty(EMPTY_FORM)).toBe(false);
  });
  it('is dirty once mileage or notes are typed', () => {
    expect(isRentalFormDirty({ ...EMPTY_FORM, mileage: '1200' })).toBe(true);
    expect(isRentalFormDirty({ ...EMPTY_FORM, notes: 'scratch' })).toBe(true);
  });
  it('ignores whitespace-only notes', () => {
    expect(isRentalFormDirty({ ...EMPTY_FORM, notes: '   ' })).toBe(false);
  });
  it('is dirty when a checklist item, fuel level or voucher changes', () => {
    expect(isRentalFormDirty({ ...EMPTY_FORM, checklist: { ...EMPTY_FORM.checklist, body: true } })).toBe(true);
    expect(isRentalFormDirty({ ...EMPTY_FORM, fuelLevel: '1/2' })).toBe(true);
    expect(isRentalFormDirty({ ...EMPTY_FORM, issueVoucher: true })).toBe(true);
  });
});
