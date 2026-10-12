import { describe, expect, it } from 'vitest';
import { incentiveJobTypeOptions, jobTypeLabel } from './incentiveJobTypes';

describe('jobTypeLabel', () => {
  it('turns engine codes into sentence case', () => {
    expect(jobTypeLabel('REPLACEMENT_DELIVERY')).toBe('Replacement delivery');
    expect(jobTypeLabel('LTA_INSPECTION')).toBe('LTA inspection');
    expect(jobTypeLabel('QC_INSPECTION')).toBe('QC inspection');
  });
});

describe('incentiveJobTypeOptions', () => {
  it('offers every engine job type with the code as the value', () => {
    const opts = incentiveJobTypeOptions([]);
    expect(opts.find((o) => o.value === 'RECOVERY')).toEqual({ value: 'RECOVERY', label: 'Recovery', hint: 'RECOVERY' });
  });
  it('keeps job types that only exist on saved rules, so nothing becomes unpickable', () => {
    const opts = incentiveJobTypeOptions(['LEGACY_THING', 'RECOVERY']);
    expect(opts.filter((o) => o.value === 'RECOVERY')).toHaveLength(1);
    expect(opts.some((o) => o.value === 'LEGACY_THING')).toBe(true);
  });
  it('is sorted by label', () => {
    const labels = incentiveJobTypeOptions([]).map((o) => o.label);
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
  });
});
