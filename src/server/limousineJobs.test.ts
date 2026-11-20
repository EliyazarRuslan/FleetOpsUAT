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

describe('mileage rules', () => {
  it('allows whole numbers with the end at or above the start', async () => {
    const { mileageRuleError, mileageShape } = await import('./limousineJobs');
    const { z } = await import('zod');
    const schema = z.object(mileageShape);
    expect(schema.safeParse({ startMileage: 100, endMileage: 100 }).success).toBe(true);
    expect(schema.safeParse({ startMileage: 1.5 }).success).toBe(false);
    expect(schema.safeParse({ startMileage: -1 }).success).toBe(false);
    expect(schema.safeParse({ endMileage: 10_000_000 }).success).toBe(false);
    expect(mileageRuleError({ startMileage: 100, endMileage: 99 })).toMatch(/cannot be less/);
    expect(mileageRuleError({ startMileage: 100 })).toBeNull();
  });
});
