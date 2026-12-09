import { describe, expect, it } from 'vitest';
import { withOccurrenceKeys } from './occurrenceKeys';

describe('withOccurrenceKeys', () => {
  it('keeps the own key for the first occurrence and numbers repeats', () => {
    const keyed = withOccurrenceKeys(['a', 'b', 'a', 'a'], (v) => v);
    expect(keyed.map((k) => k.key)).toEqual(['a', 'b', 'a#2', 'a#3']);
    expect(keyed.map((k) => k.item)).toEqual(['a', 'b', 'a', 'a']);
  });

  it('returns an empty list for no items', () => {
    expect(withOccurrenceKeys([], String)).toEqual([]);
  });
});
