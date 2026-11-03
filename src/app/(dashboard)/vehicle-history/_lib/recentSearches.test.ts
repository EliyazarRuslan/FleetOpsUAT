import { describe, expect, it } from 'vitest';
import { RECENT_SEARCHES_LIMIT, parseRecent, pushRecent } from './recentSearches';

describe('parseRecent', () => {
  it('reads a stored plate list, normalised and de-duplicated', () => {
    expect(parseRecent(JSON.stringify([' sma1a ', 'SMA1A', 'SGX2B', 3, '']))).toEqual(['SMA1A', 'SGX2B']);
  });

  it('treats missing or corrupt storage as empty', () => {
    expect(parseRecent(null)).toEqual([]);
    expect(parseRecent('{not json')).toEqual([]);
    expect(parseRecent('{"a":1}')).toEqual([]);
  });
});

describe('pushRecent', () => {
  it('puts the newest plate first without duplicates', () => {
    expect(pushRecent(['A1', 'B2'], 'b2')).toEqual(['B2', 'A1']);
  });

  it('caps the list and leaves the input untouched', () => {
    const full = Array.from({ length: RECENT_SEARCHES_LIMIT }, (_, i) => `P${i}`);
    const next = pushRecent(full, 'NEW');
    expect(next).toHaveLength(RECENT_SEARCHES_LIMIT);
    expect(next[0]).toBe('NEW');
    expect(full[0]).toBe('P0');
  });

  it('ignores a blank plate', () => {
    const list = ['A1'];
    expect(pushRecent(list, '  ')).toBe(list);
  });
});
