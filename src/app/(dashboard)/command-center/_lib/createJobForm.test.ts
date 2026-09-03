import { describe, it, expect } from 'vitest';
import {
  cleanScopePairs,
  hasAnyScope,
  isRequiredReady,
  resolveJobPic,
  scopeCategoryFor,
} from './createJobForm';

describe('scopeCategoryFor', () => {
  it('is RECOVERY in breakdown flow regardless of slot', () => {
    expect(scopeCategoryFor(true, '0930')).toBe('RECOVERY');
  });
  it('is RECOVERY when the picked slot is Breakdown', () => {
    expect(scopeCategoryFor(false, 'BREAKDOWN')).toBe('RECOVERY');
  });
  it('is DETAILING otherwise', () => {
    expect(scopeCategoryFor(false, '0930')).toBe('DETAILING');
    expect(scopeCategoryFor(false, undefined)).toBe('DETAILING');
  });
});

describe('resolveJobPic', () => {
  it('prefers the trimmed form value', () => {
    expect(resolveJobPic('  Alice ', 'Bob')).toBe('Alice');
  });
  it('falls back to the current user for blank or missing values', () => {
    expect(resolveJobPic('   ', 'Bob')).toBe('Bob');
    expect(resolveJobPic(undefined, 'Bob')).toBe('Bob');
  });
});

describe('hasAnyScope', () => {
  it('is false for only-blank rows', () => {
    expect(hasAnyScope([{ workshop: ' ', scope: '' }])).toBe(false);
  });
  it('is true when any row has a scope or a workshop', () => {
    expect(hasAnyScope([{ workshop: '', scope: 'Wash' }])).toBe(true);
    expect(hasAnyScope([{ workshop: 'GB Workshop', scope: '' }])).toBe(true);
  });
});

describe('isRequiredReady', () => {
  const ready = { vehicleNumber: 'SBA1A', replacementDecision: 'NONE', date: '2026-09-03', timeSlot: '0930' };

  it('passes when every required field is present', () => {
    expect(isRequiredReady(ready, true)).toBe(true);
    expect(isRequiredReady({ ...ready, replacementDecision: 'NEEDED' }, true)).toBe(true);
  });
  it('blocks until the replacement decision is picked', () => {
    expect(isRequiredReady({ ...ready, replacementDecision: '' }, true)).toBe(false);
  });
  it('blocks on a missing plate, scope, date or slot', () => {
    expect(isRequiredReady({ ...ready, vehicleNumber: ' ' }, true)).toBe(false);
    expect(isRequiredReady(ready, false)).toBe(false);
    expect(isRequiredReady({ ...ready, date: '' }, true)).toBe(false);
    expect(isRequiredReady({ ...ready, timeSlot: '' }, true)).toBe(false);
  });
});

describe('cleanScopePairs', () => {
  it('trims values and drops rows that are blank on both sides', () => {
    expect(
      cleanScopePairs([
        { workshop: ' GB ', scope: ' Wash ' },
        { workshop: '', scope: '   ' },
        { workshop: '', scope: 'Polish' },
      ]),
    ).toEqual([
      { workshop: 'GB', scope: 'Wash' },
      { workshop: '', scope: 'Polish' },
    ]);
  });
});
