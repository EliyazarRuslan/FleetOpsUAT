import { describe, expect, it } from 'vitest';
import { jobCountLabel, recoveryCrew, replacementLabel } from './format';

describe('recoveryCrew', () => {
  it('prefers the completer, then the attendee', () => {
    expect(recoveryCrew({ completed_by: 'Tan Ah Kow', attended_by: 'Lee' })).toBe('Tan Ah Kow');
    expect(recoveryCrew({ completed_by: null, attended_by: 'Lee' })).toBe('Lee');
    expect(recoveryCrew({ completed_by: ' ', attended_by: null })).toBe('—');
  });
});

describe('replacementLabel', () => {
  it('adds the model when known', () => {
    expect(replacementLabel({ replacement_vehicle: 'SGX1A', replacement_vehicle_model: 'Hiace' })).toBe('SGX1A (Hiace)');
    expect(replacementLabel({ replacement_vehicle: 'SGX1A', replacement_vehicle_model: null })).toBe('SGX1A');
    expect(replacementLabel({ replacement_vehicle: null, replacement_vehicle_model: 'Hiace' })).toBeNull();
  });
});

describe('jobCountLabel', () => {
  it('names the count as jobs', () => {
    expect(jobCountLabel(41)).toBe('41 completed recovery jobs');
    expect(jobCountLabel(1)).toBe('1 completed recovery job');
  });
});
