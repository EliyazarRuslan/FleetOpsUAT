import { describe, expect, it } from 'vitest';
import { formatPreopenRef, parsePreopenRef } from './refNo';

describe('pre-open refs', () => {
  it('formats POC-YYYY-NNNNN, zero padded', () => {
    expect(formatPreopenRef(2026, 7)).toBe('POC-2026-00007');
    expect(formatPreopenRef(2026, 99999)).toBe('POC-2026-99999');
  });

  it('throws RangeError instead of producing a malformed ref', () => {
    expect(() => formatPreopenRef(2026, 0)).toThrow(RangeError);
    expect(() => formatPreopenRef(2026, 100000)).toThrow(RangeError);
    expect(() => formatPreopenRef(999, 1)).toThrow(RangeError);
    expect(() => formatPreopenRef(2026, 1.5)).toThrow(RangeError);
  });

  it('parses its own output and nothing else', () => {
    expect(parsePreopenRef('POC-2026-00007')).toEqual({ year: 2026, seq: 7 });
    expect(parsePreopenRef(' poc-2026-00007 ')).toEqual({ year: 2026, seq: 7 });
    expect(parsePreopenRef('DMG-2026-00007')).toBeNull();
    expect(parsePreopenRef('POC-26-7')).toBeNull();
    expect(parsePreopenRef('POC-2026-00000')).toBeNull();
  });
});
