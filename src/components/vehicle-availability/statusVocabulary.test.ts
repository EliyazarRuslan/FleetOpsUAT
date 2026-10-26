import { describe, expect, it } from 'vitest';
import {
  POOL_STATUS_OPTIONS,
  STATUS_OPTIONS,
  UNCATEGORISED,
  editableStatusOptions,
  matchesStatusKey,
  statusDisplay,
  statusFilterOptions,
  statusKey,
  storedValueFor,
} from './statusVocabulary';

describe('statusKey', () => {
  it('collapses whitespace and case', () => {
    expect(statusKey('Reserved  for Short Term')).toBe('reserved for short term');
    expect(statusKey(' reserved FOR short term ')).toBe('reserved for short term');
  });
  it('merges LT into Long term', () => {
    expect(statusKey('LT')).toBe(statusKey('Long Term'));
    expect(statusKey('lt')).toBe('long term');
  });
  it('keeps LT Standby distinct from Long term', () => {
    expect(statusKey('LT Standby')).not.toBe(statusKey('Long Term'));
  });
});

describe('statusDisplay', () => {
  it('sentence-cases stored values', () => {
    expect(statusDisplay('Reserved For Replacement')).toBe('Reserved for replacement');
    expect(statusDisplay('Reserved  for Short Term')).toBe('Reserved for short term');
    expect(statusDisplay('Pending QC')).toBe('Pending QC');
    expect(statusDisplay('PENDING REPAIR')).toBe('Pending repair');
  });
  it('shows LT and Long Term as one label', () => {
    expect(statusDisplay('LT')).toBe('Long term');
    expect(statusDisplay('Long Term')).toBe('Long term');
  });
  it('keeps acronyms readable', () => {
    expect(statusDisplay('C&C LOU')).toBe('C&C LOU');
    expect(statusDisplay('LT Standby')).toBe('LT standby');
  });
  it('shows a dash for blank', () => {
    expect(statusDisplay(null)).toBe('—');
    expect(statusDisplay('  ')).toBe('—');
  });
});

describe('status lists', () => {
  it('has one entry per display label', () => {
    const labels = STATUS_OPTIONS.map(statusDisplay);
    expect(new Set(labels).size).toBe(labels.length);
    expect(STATUS_OPTIONS).not.toContain('LT');
    expect(STATUS_OPTIONS).toContain('Pending Repair');
  });
  it('every pool status is in the shared list', () => {
    const keys = new Set(STATUS_OPTIONS.map(statusKey));
    for (const s of POOL_STATUS_OPTIONS) expect(keys.has(statusKey(s))).toBe(true);
  });
});

describe('statusFilterOptions', () => {
  it('merges casing variants and LT/Long Term with summed counts, in list order', () => {
    const opts = statusFilterOptions({ LT: 3, 'Long Term': 2, Available: 5, 'available ': 1, Mystery: 1 });
    expect(opts).toEqual([
      { value: 'available', label: 'Available', count: 6 },
      { value: 'long term', label: 'Long term', count: 5 },
      { value: 'mystery', label: 'Mystery', count: 1 },
    ]);
  });
  it('is empty without stats', () => {
    expect(statusFilterOptions(undefined)).toEqual([]);
  });
});

describe('matchesStatusKey', () => {
  it('matches any stored spelling of the key', () => {
    expect(matchesStatusKey('LT', 'long term')).toBe(true);
    expect(matchesStatusKey('Long Term', 'long term')).toBe(true);
    expect(matchesStatusKey('Available', 'long term')).toBe(false);
  });
  it('matches everything for an empty key', () => {
    expect(matchesStatusKey(null, '')).toBe(true);
  });
});

describe('editableStatusOptions / storedValueFor', () => {
  it('selects the list entry for a legacy spelling', () => {
    expect(storedValueFor('LT', STATUS_OPTIONS)).toBe('Long Term');
    expect(storedValueFor('reserved for short term', STATUS_OPTIONS)).toBe('Reserved  for Short Term');
  });
  it('keeps an unknown current value selectable', () => {
    const opts = editableStatusOptions('Mystery', STATUS_OPTIONS);
    expect(opts[0]).toEqual({ value: 'Mystery', label: 'Mystery' });
    expect(opts).toHaveLength(STATUS_OPTIONS.length + 1);
  });
  it('labels options in sentence case', () => {
    expect(editableStatusOptions('', POOL_STATUS_OPTIONS).find((o) => o.value === 'Reserved For Replacement')?.label)
      .toBe('Reserved for replacement');
  });
});

it('uses one term for no category', () => {
  expect(UNCATEGORISED).toBe('Uncategorised');
});
