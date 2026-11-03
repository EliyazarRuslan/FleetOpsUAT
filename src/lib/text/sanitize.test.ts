import { describe, expect, it } from 'vitest';
import { stripControlChars } from './sanitize';

describe('stripControlChars', () => {
  it('single-line mode replaces newlines and all controls', () => {
    expect(stripControlChars('a\nb\tc\u0000d\u007Fe\u0085f')).toBe('a b c d e f');
  });
  it('keepNewlines preserves \\n but strips other controls', () => {
    expect(stripControlChars('a\nb\tc\u0000d\r\u0085', { keepNewlines: true })).toBe('a\nb c d  ');
  });
  it('leaves normal text alone', () => {
    expect(stripControlChars('Hello, wörld 123')).toBe('Hello, wörld 123');
  });
});
