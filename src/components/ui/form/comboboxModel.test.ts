import { describe, expect, it } from 'vitest';
import {
  buildComboboxRows,
  emptyMessage,
  filterOptions,
  matchOption,
  moveActive,
  pickMessage,
  selectedLabel,
  type ComboboxOption,
} from './comboboxModel';

const OPTS: ComboboxOption[] = [
  { value: 'SNU8247B', label: 'SNU8247B', hint: 'Toyota Corolla · Acme' },
  { value: 'SBA1234A', label: 'SBA1234A', hint: 'Honda Jazz' },
  { value: 'GBA9A', label: 'GBA9A' },
];

describe('filterOptions', () => {
  it('returns every option for a blank query', () => {
    expect(filterOptions(OPTS, '  ')).toHaveLength(3);
  });
  it('matches label or hint, case-insensitively', () => {
    expect(filterOptions(OPTS, 'snu').map((o) => o.value)).toEqual(['SNU8247B']);
    expect(filterOptions(OPTS, 'jazz').map((o) => o.value)).toEqual(['SBA1234A']);
  });
  it('ranks prefix matches before contains matches', () => {
    const opts = [{ value: 'b', label: 'Big Ang Mo Kio' }, { value: 'a', label: 'Ang Mo Kio' }];
    expect(filterOptions(opts, 'ang').map((o) => o.value)).toEqual(['a', 'b']);
  });
});

describe('emptyMessage', () => {
  it('names the noun and the query', () => {
    expect(emptyMessage('plates', 'zzz')).toBe("No plates match 'zzz'");
  });
  it('falls back when nothing is typed', () => {
    expect(emptyMessage('workshops', '')).toBe('No workshops to show');
  });
});

describe('buildComboboxRows', () => {
  it('adds an explicit free-text row only when allowed and the query has no exact match', () => {
    const rows = buildComboboxRows(OPTS, 'SXX1', { allowFreeText: true, freeTextLabel: (q) => `Use '${q}'` });
    expect(rows.at(-1)).toEqual({ value: 'SXX1', label: "Use 'SXX1'", freeText: true });
  });
  it('omits the free-text row when the query already matches an option exactly', () => {
    const rows = buildComboboxRows(OPTS, 'gba9a', { allowFreeText: true });
    expect(rows.some((r) => r.freeText)).toBe(false);
  });
  it('never adds free text when not allowed', () => {
    expect(buildComboboxRows(OPTS, 'SXX1', {}).length).toBe(0);
  });
});

describe('moveActive', () => {
  it('clamps at both ends', () => {
    expect(moveActive(0, -1, 3)).toBe(0);
    expect(moveActive(2, 1, 3)).toBe(2);
    expect(moveActive(1, 1, 3)).toBe(2);
  });
  it('handles Home/End and an empty list', () => {
    expect(moveActive(1, 'first', 3)).toBe(0);
    expect(moveActive(1, 'last', 3)).toBe(2);
    expect(moveActive(0, 1, 0)).toBe(-1);
  });
});

describe('selectedLabel', () => {
  it('uses the option label, else the raw value (legacy free text)', () => {
    expect(selectedLabel([{ value: 'x', label: 'Ex' }], 'x')).toBe('Ex');
    expect(selectedLabel([], 'Legacy shop')).toBe('Legacy shop');
  });
});

describe('matchOption', () => {
  it('finds the option whose value or label equals the typed text, ignoring case and spaces', () => {
    expect(matchOption(OPTS, ' sba1234a ')?.value).toBe('SBA1234A');
    expect(matchOption([{ value: 'C1', label: 'Acme Pte Ltd' }], 'acme pte ltd')?.value).toBe('C1');
  });
  it('returns undefined for a partial or blank match', () => {
    expect(matchOption(OPTS, 'SBA12')).toBeUndefined();
    expect(matchOption(OPTS, '  ')).toBeUndefined();
  });
});

describe('pickMessage', () => {
  it('reads "Pick a plate from the list"', () => {
    expect(pickMessage('plate')).toBe('Pick a plate from the list');
    expect(pickMessage('company')).toBe('Pick a company from the list');
  });
  it('uses "an" before a vowel', () => {
    expect(pickMessage('outlet')).toBe('Pick an outlet from the list');
  });
});
