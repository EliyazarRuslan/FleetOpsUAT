import { describe, expect, it } from 'vitest';
import { REASON_OPTIONS, createPayload, customerCodeOptions, missingReference, toIsoFromLocal } from './followUpForm';

describe('followUpForm', () => {
  it('labels reasons in sentence case', () => {
    expect(REASON_OPTIONS.map((o) => o.label)).toEqual(['Return vehicle', 'Claim bill', 'Voucher send', 'Quote chase', 'General']);
  });

  it('converts a local date-time to ISO, null when blank or invalid', () => {
    expect(toIsoFromLocal('')).toBeNull();
    expect(toIsoFromLocal('nope')).toBeNull();
    expect(toIsoFromLocal('2026-10-12T09:30')).toBe(new Date('2026-10-12T09:30').toISOString());
  });

  it('needs at least one reference', () => {
    expect(missingReference({ jobId: ' ', breakdownId: '', customerCode: '' })).toBe(true);
    expect(missingReference({ jobId: '', breakdownId: 'B1', customerCode: '' })).toBe(false);
  });

  it('builds the create payload with trimmed, non-empty fields only', () => {
    expect(createPayload({ reason: 'GENERAL', dueAt: '2026-10-12T09:30', jobId: ' J1 ', breakdownId: '', customerCode: 'C9', notes: '  ' })).toEqual({
      reason: 'GENERAL',
      dueAt: new Date('2026-10-12T09:30').toISOString(),
      jobId: 'J1',
      customerCode: 'C9',
    });
  });

  it('turns customer options into code-valued options and drops rows without a code', () => {
    expect(customerCodeOptions([
      { value: 'Acme', label: 'Acme', hint: 'C001' },
      { value: 'NoCode', label: 'NoCode' },
    ])).toEqual([{ value: 'C001', label: 'Acme', hint: 'C001' }]);
  });
});
