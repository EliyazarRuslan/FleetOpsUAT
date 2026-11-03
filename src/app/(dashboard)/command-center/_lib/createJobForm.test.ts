import { describe, it, expect } from 'vitest';
import {
  cleanScopePairs,
  hasAnyScope,
  isRequiredReady,
  resolveJobPic,
  initialCreateSlot,
  isCreateDirty,
  scheduleSlotOptions,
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

describe('scheduleSlotOptions', () => {
  const values = (o: { value: string }[]) => o.map((x) => x.value);
  it('offers Open Rental and Close Rental once each — the merged RETURNS lane is not a separate choice', () => {
    const v = values(scheduleSlotOptions({ breakdownFlow: false }));
    expect(v).toContain('OPEN_RENTAL');
    expect(v).toContain('CLOSE_RENTAL');
    expect(v).not.toContain('RETURNS');
    expect(new Set(v).size).toBe(v.length);
  });
  it('locks to Breakdown in the breakdown flow', () => {
    expect(values(scheduleSlotOptions({ breakdownFlow: true }))).toEqual(['BREAKDOWN']);
  });
  it('keeps a job\'s current legacy or unknown lane listed so an untouched save keeps it', () => {
    expect(values(scheduleSlotOptions({ breakdownFlow: false, current: 'RETURNS' }))).toContain('RETURNS');
    expect(values(scheduleSlotOptions({ breakdownFlow: false, current: 'ODD' }))[0]).toBe('ODD');
  });
});

describe('initialCreateSlot', () => {
  it('defaults to the first timed slot', () => {
    expect(initialCreateSlot(false, undefined)).toBe('0930');
  });
  it('is Breakdown in the breakdown flow', () => {
    expect(initialCreateSlot(true, '1130')).toBe('BREAKDOWN');
  });
  it('maps the merged rental lane to Open Rental (a new job has no replacement plate yet)', () => {
    expect(initialCreateSlot(false, 'RETURNS')).toBe('OPEN_RENTAL');
  });
  it('keeps any other lane', () => {
    expect(initialCreateSlot(false, 'CLOSE_RENTAL')).toBe('CLOSE_RENTAL');
  });
});

describe('isCreateDirty', () => {
  const blank = [{ workshop: '', scope: '' }];
  it('is clean with only the prefilled schedule and status', () => {
    expect(isCreateDirty({ timeSlot: '0930', status: 'PENDING', date: '2026-10-12' }, blank)).toBe(false);
  });
  it('is dirty once anything is typed', () => {
    expect(isCreateDirty({ timeSlot: '0930', vehicleNumber: 'SBA1' }, blank)).toBe(true);
    expect(isCreateDirty({ timeSlot: '0930' }, [{ workshop: 'W', scope: '' }])).toBe(true);
  });
  it('ignores whitespace', () => {
    expect(isCreateDirty({ remarks: '  ' }, blank)).toBe(false);
  });
});
