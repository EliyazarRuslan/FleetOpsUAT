import { describe, expect, it } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { cleanlinessSections, conditionCleanlinessFrom } from './cleanliness';

describe('conditionCleanlinessFrom', () => {
  it('maps YES → CLEAN, NO → DIRTY, anything else → null', () => {
    expect(conditionCleanlinessFrom({ 'close.cleanliness': 'YES' }, 'close')).toBe('CLEAN');
    expect(conditionCleanlinessFrom({ 'close.cleanliness': 'NO' }, 'close')).toBe('DIRTY');
    expect(conditionCleanlinessFrom({ 'close.cleanliness': '' }, 'close')).toBeNull();
    expect(conditionCleanlinessFrom({ 'close.cleanliness': null }, 'close')).toBeNull();
    expect(conditionCleanlinessFrom({ 'open.cleanliness': 'NO' }, 'close')).toBeNull();
  });
});

describe('cleanlinessSections', () => {
  it('rental vouchers: both legs carry a condition and the YES / NO question', () => {
    expect(cleanlinessSections(getVoucherTemplate('ccr-st-rental-commercial'))).toEqual(['open', 'close']);
    expect(cleanlinessSections(getVoucherTemplate('ccr-lt-rental-passenger'))).toEqual(['open', 'close']);
  });

  it('templates without a condition section or without the question are skipped', () => {
    expect(cleanlinessSections(getVoucherTemplate('spare-key-undertaking'))).toEqual([]);
  });
});
