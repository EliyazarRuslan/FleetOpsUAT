import { describe, expect, it } from 'vitest';
import type { LimousineSubcon } from '@/lib/limousineSubconRates';
import { filterSubcons, subconPickerKeyAction, subconPickerPlaceholder, subconPickerValue } from './subconPicker';

const TOP = { id: 'top', name: 'Top Limo' } as LimousineSubcon;
const STAR = { id: 'star', name: 'Star Cars' } as LimousineSubcon;

describe('filterSubcons', () => {
  it('matches the trimmed text anywhere in the name, any case', () => {
    expect(filterSubcons([TOP, STAR], '  limo ')).toEqual([TOP]);
    expect(filterSubcons([TOP, STAR], ' ')).toEqual([TOP, STAR]);
  });
});

describe('subconPickerKeyAction', () => {
  it('wraps the highlight with the arrow keys', () => {
    expect(subconPickerKeyAction('ArrowDown', false, 2, 3)).toEqual({ kind: 'move', index: 0 });
    expect(subconPickerKeyAction('ArrowUp', true, 0, 3)).toEqual({ kind: 'move', index: 2 });
  });
  it('chooses on Enter only while open, closes on Escape, ignores the rest', () => {
    expect(subconPickerKeyAction('Enter', true, 0, 3)).toEqual({ kind: 'choose' });
    expect(subconPickerKeyAction('Enter', false, 0, 3)).toBeNull();
    expect(subconPickerKeyAction('Escape', true, 0, 3)).toEqual({ kind: 'close' });
    expect(subconPickerKeyAction('a', true, 0, 3)).toBeNull();
  });
});

describe('picker text', () => {
  it('shows the picked name in a closed compact box', () => {
    expect(subconPickerValue(true, false, TOP, 'to')).toBe('Top Limo');
    expect(subconPickerValue(true, true, TOP, 'to')).toBe('to');
    expect(subconPickerValue(false, false, TOP, 'to')).toBe('to');
  });
  it('hints at switching when a subcon is picked (full size only)', () => {
    expect(subconPickerPlaceholder(false, TOP)).toBe('Top Limo — search to switch');
    expect(subconPickerPlaceholder(true, TOP)).toBe('Search subcons');
    expect(subconPickerPlaceholder(false, null)).toBe('Search subcons');
  });
});
