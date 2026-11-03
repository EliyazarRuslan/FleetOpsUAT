import { describe, expect, it } from 'vitest';
import { mergeSearch, parseEnum, parsePage } from './urlState';

describe('mergeSearch', () => {
  it('sets, replaces and keeps unrelated keys', () => {
    expect(mergeSearch('?tab=a&x=1', { tab: 'b' })).toBe('tab=b&x=1');
    expect(mergeSearch('', { q: 'snc 1' })).toBe('q=snc+1');
  });
  it('drops empty, null, false and default values', () => {
    expect(mergeSearch('a=1&b=2&c=3&d=4', { a: '', b: null, c: false, d: undefined })).toBe('');
    expect(mergeSearch('page=3', { page: 1 }, { page: '1' })).toBe('');
    expect(mergeSearch('', { tab: 'anomalies' }, { tab: 'anomalies' })).toBe('');
  });
  it('writes true as 1 and numbers as strings', () => {
    expect(mergeSearch('', { stale: true, page: 4 })).toBe('stale=1&page=4');
  });
});

describe('parseEnum', () => {
  const tabs = ['anomalies', 'forecast'] as const;
  it('accepts allowed values only', () => {
    expect(parseEnum('forecast', tabs, 'anomalies')).toBe('forecast');
    expect(parseEnum('nope', tabs, 'anomalies')).toBe('anomalies');
    expect(parseEnum(null, tabs, 'anomalies')).toBe('anomalies');
  });
});

describe('parsePage', () => {
  it('reads positive integers and falls back to 1', () => {
    expect(parsePage('4')).toBe(4);
    expect(parsePage('0')).toBe(1);
    expect(parsePage('-2')).toBe(1);
    expect(parsePage('2.7')).toBe(2);
    expect(parsePage('abc')).toBe(1);
    expect(parsePage(null)).toBe(1);
  });
});
