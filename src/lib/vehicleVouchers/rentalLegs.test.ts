import { describe, expect, it } from 'vitest';
import {
  OPEN_VOUCHER_FIELD_KEY,
  RENTAL_LEG_TYPE_IDS,
  isTwoSectionRentalType,
  rentalLegOf,
  rentalLegTypeId,
  rentalTermOf,
} from './rentalLegs';

describe('rentalLegTypeId', () => {
  it('builds the one-leg ids', () => {
    expect(rentalLegTypeId('st', 'open', 'PASSENGER')).toBe('rental-st-open-passenger');
    expect(rentalLegTypeId('lt', 'close', 'COMMERCIAL')).toBe('rental-lt-close-commercial');
  });
  it('lists the eight ids', () => {
    expect(RENTAL_LEG_TYPE_IDS).toHaveLength(8);
    expect(new Set(RENTAL_LEG_TYPE_IDS).size).toBe(8);
  });
});

describe('rentalLegOf', () => {
  it('reads the leg of a one-leg id, null otherwise', () => {
    expect(rentalLegOf('rental-lt-close-passenger')).toBe('close');
    expect(rentalLegOf('rental-st-open-commercial')).toBe('open');
    expect(rentalLegOf('rental-st-passenger')).toBeNull();
    expect(rentalLegOf('exchange-passenger')).toBeNull();
  });
});

describe('rentalTermOf', () => {
  it('works for new and two-section ids', () => {
    expect(rentalTermOf('rental-st-passenger')).toBe('st');
    expect(rentalTermOf('rental-lt-open-commercial')).toBe('lt');
    expect(rentalTermOf('service-breakdown')).toBeNull();
    expect(rentalTermOf('exchange-passenger')).toBeNull();
  });
});

describe('isTwoSectionRentalType', () => {
  it('is true only for the four old ids', () => {
    expect(isTwoSectionRentalType('rental-lt-commercial')).toBe(true);
    expect(isTwoSectionRentalType('rental-st-passenger')).toBe(true);
    expect(isTwoSectionRentalType('rental-lt-open-commercial')).toBe(false);
    expect(isTwoSectionRentalType('exchange-passenger')).toBe(false);
  });
});

it('names the Open link field', () => {
  expect(OPEN_VOUCHER_FIELD_KEY).toBe('openVoucherNo');
});
