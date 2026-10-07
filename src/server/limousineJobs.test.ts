import { describe, expect, it } from 'vitest';
import { malaysiaRuleError } from './limousineJobs';

describe('malaysiaRuleError', () => {
  it('passes a non-Malaysia job and a valid Malaysia Disposal', () => {
    expect(malaysiaRuleError({ serviceType: 'TRANSFER' })).toBeNull();
    expect(malaysiaRuleError({ serviceType: 'DISPOSAL', malaysiaDestination: 'JOHOR_BAHRU', vehicleType: '13-Seater' })).toBeNull();
    expect(malaysiaRuleError({ serviceType: 'DISPOSAL', malaysiaDestination: 'OTHERS' })).toBeNull(); // vehicle type not chosen yet
  });
  it('rejects Malaysia on a Transfer or with another vehicle type', () => {
    expect(malaysiaRuleError({ serviceType: 'TRANSFER', malaysiaDestination: 'MALACCA' })).toBe('Malaysia Disposal applies to Disposal jobs only');
    expect(malaysiaRuleError({ serviceType: 'DISPOSAL', malaysiaDestination: 'MALACCA', vehicleType: 'S-Class' })).toBe('Malaysia Disposal uses V-Class or 13-Seater only');
  });
});
