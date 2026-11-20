import { describe, expect, it } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { cleanlinessSections, conditionCleanlinessFrom } from './cleanliness';

describe('conditionCleanlinessFrom', () => {
  it('maps Yes -> CLEAN, No -> DIRTY (case-insensitive), anything else -> null', () => {
    expect(conditionCleanlinessFrom({ 'close.cleanliness': 'Yes' }, 'close')).toBe('CLEAN');
    expect(conditionCleanlinessFrom({ 'close.cleanliness': 'yes' }, 'close')).toBe('CLEAN');
    expect(conditionCleanlinessFrom({ 'close.cleanliness': 'No' }, 'close')).toBe('DIRTY');
    expect(conditionCleanlinessFrom({ 'close.cleanliness': ' NO ' }, 'close')).toBe('DIRTY');
    expect(conditionCleanlinessFrom({ 'close.cleanliness': '' }, 'close')).toBeNull();
    expect(conditionCleanlinessFrom({ 'close.cleanliness': null }, 'close')).toBeNull();
    expect(conditionCleanlinessFrom({ 'open.cleanliness': 'No' }, 'close')).toBeNull();
  });
});

describe('cleanlinessSections', () => {
  it('rental templates ask Yes / No cleanliness in the open and close sections', () => {
    expect(cleanlinessSections(getVoucherTemplate('rental-st-passenger'))).toEqual(['open', 'close']);
  });

  it('templates without a condition section or without the question are skipped', () => {
    const rental = getVoucherTemplate('rental-st-commercial');
    expect(cleanlinessSections(getVoucherTemplate('exchange-passenger'))).toEqual([]);
    expect(cleanlinessSections({ ...rental, sections: rental.sections.map((s) => ({ ...s, condition: undefined })) })).toEqual([]);
  });
});
