import { describe, expect, it } from 'vitest';
import { rateLogCountText, rateLogEmptyText, rateLogSuggestions } from './rateLogView';

const ITEMS = [
  'General Rates - Normal Period - 44-Seater - Transfer Standard',
  'General Rates - Peak Period - 44-Seater - Transfer Standard',
  'Subcon Rates - Top Limo - Normal Period - 13-Seater - Transfer',
];

describe('rateLogSuggestions', () => {
  it('needs two typed characters', () => {
    expect(rateLogSuggestions(ITEMS, ' g ')).toEqual([]);
  });
  it('matches every word and leaves out the exact text typed', () => {
    expect(rateLogSuggestions(ITEMS, 'general 44 normal')).toEqual([ITEMS[0]]);
    expect(rateLogSuggestions(ITEMS, ITEMS[0].toUpperCase())).toEqual([]);
  });
  it('caps the list', () => {
    expect(rateLogSuggestions(ITEMS, 'rates', 2)).toHaveLength(2);
  });
});

describe('rateLogCountText', () => {
  it('reads the count, more marker and search', () => {
    expect(rateLogCountText(1, false, '')).toBe('1 change, newest first.');
    expect(rateLogCountText(200, true, 'seater')).toBe('200+ changes matching “seater”, newest first.');
  });
});

describe('rateLogEmptyText', () => {
  it('tells a filtered miss from an empty log', () => {
    expect(rateLogEmptyText(true).title).toBe('No changes match');
    expect(rateLogEmptyText(false).title).toBe('No rate changes logged yet');
  });
});
