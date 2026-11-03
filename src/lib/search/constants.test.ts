import { describe, expect, it } from 'vitest';
import { isSafeInternalHref, normalizeSearchQuery } from './constants';

describe('isSafeInternalHref', () => {
  it.each([
    '/vehicle-history?vehicle=SBA1234X',
    '/command-center?date=2026-10-30&job=j1',
    '/customers?code=A%26B',
    '/fleet?tab=fleet-listing&q=SBA%201',
  ])('accepts same-origin path %s', (href) => {
    expect(isSafeInternalHref(href)).toBe(true);
  });

  it.each([
    ['tab smuggling', '/\t/evil.com'],
    ['newline smuggling', '/\n/evil.com'],
    ['carriage return', '/\r/evil.com'],
    ['NUL', '/a\u0000b'],
    ['DEL', '/a\u007Fb'],
    ['protocol-relative', '//evil.com'],
    ['backslash host', '/\\evil.com'],
    ['absolute URL', 'https://evil.com/'],
    ['javascript:', 'javascript:alert(1)'],
    ['relative', 'vehicle-history'],
    ['empty', ''],
  ])('rejects %s', (_label, href) => {
    expect(isSafeInternalHref(href)).toBe(false);
  });

  it('rejects non-strings', () => {
    expect(isSafeInternalHref(undefined)).toBe(false);
    expect(isSafeInternalHref({ toString: () => '/x' })).toBe(false);
  });
});

describe('normalizeSearchQuery', () => {
  it('NFKC, collapses whitespace, trims', () => {
    expect(normalizeSearchQuery('  ＡＢ \t c ')).toBe('AB c');
  });
});
