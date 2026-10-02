import { describe, it, expect } from 'vitest';
import { DEFAULT_FORM_RULES, effectiveRules, isRequired, missingRequired } from './catalog';

describe('form rules catalog', () => {
  it('defaults: Action Taken is required on both forms; Remarks optional on detailing', () => {
    expect(DEFAULT_FORM_RULES['mobile-breakdown-report'].actionTaken).toBe(true);
    expect(DEFAULT_FORM_RULES['mobile-detailing-job'].actionTaken).toBe(true);
    expect(DEFAULT_FORM_RULES['mobile-detailing-job'].remarks).toBe(false);
  });

  it('overrides win over defaults, locked fields ignore overrides, unknown keys are dropped', () => {
    const rules = effectiveRules({
      'mobile-breakdown-report': { remarks: false, jobType: false, bogus: true },
      'mobile-detailing-job': { remarks: true },
    });
    expect(rules['mobile-breakdown-report'].remarks).toBe(false);
    expect(rules['mobile-breakdown-report'].jobType).toBe(true);
    expect(rules['mobile-breakdown-report']).not.toHaveProperty('bogus');
    expect(rules['mobile-detailing-job'].remarks).toBe(true);
  });

  it('isRequired falls back for fields outside the catalog', () => {
    expect(isRequired(undefined, 'mobile-detailing-job', 'actionTaken')).toBe(true);
    expect(isRequired(undefined, 'mobile-detailing-job', 'overtimeStart', false)).toBe(false);
    expect(isRequired(undefined, 'mobile-detailing-job', 'somethingHardCoded', true)).toBe(true);
  });

  it('missingRequired lists blank required catalog fields only', () => {
    const rules = effectiveRules({ 'mobile-detailing-job': { remarks: true } });
    expect(missingRequired(rules, 'mobile-detailing-job', { vehicleNumber: 'GBN1A', jobPic: 'Ali', actionTaken: '  ', remarks: '' }))
      .toEqual(['actionTaken', 'remarks']);
    expect(missingRequired(rules, 'mobile-breakdown-report', { jobType: 'BREAKDOWN', callTakenBy: 'x', model: 'm', company: 'c', location: 'l', breakdownDetails: 'd', actionTaken: 'a', remarks: 'r', replacementNeeded: false }))
      .toEqual([]);
    expect(missingRequired(rules, 'mobile-breakdown-report', { replacementNeeded: null })).toContain('replacementNeeded');
  });
});
