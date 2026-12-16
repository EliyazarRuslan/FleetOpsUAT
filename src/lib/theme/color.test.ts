import { describe, expect, it } from 'vitest';
import { contrast, hex, mix, oklch, parseHex, reach, toOklch } from './color';

const WHITE = parseHex('#FFFFFF');
const BLACK = parseHex('#000000');

describe('colour engine', () => {
  it('measures WCAG contrast', () => {
    expect(contrast(WHITE, BLACK)).toBeCloseTo(21, 5);
    expect(contrast(parseHex('#94A3B8'), WHITE)).toBeCloseTo(2.56, 2);
    expect(contrast(parseHex('#F5A623'), WHITE)).toBeCloseTo(2.03, 2);
    expect(contrast(parseHex('#404E63'), WHITE)).toBeGreaterThanOrEqual(7);
  });
  it('round-trips sRGB through OKLCH', () => {
    for (const value of ['#F5A623', '#1C1C1E', '#0C747C', '#DB2777']) {
      const { l, c, h } = toOklch(parseHex(value));
      expect(hex(oklch(l, c, h))).toBe(value);
    }
  });
  it('maps an out-of-gamut colour by lowering chroma only', () => {
    const mapped = toOklch(oklch(0.7, 0.4, 150));
    expect(mapped.l).toBeCloseTo(0.7, 2);
    expect(mapped.c).toBeLessThan(0.4);
  });
  it('mixes and formats', () => {
    expect(hex(mix(WHITE, BLACK, 0.5))).toBe('#808080');
    expect(() => parseHex('rgb(0,0,0)')).toThrow('Not a hex colour: rgb(0,0,0)');
  });
  it('reach() meets the ratio on every background', () => {
    const backgrounds = ['#FFFFFF', '#F5F0EB', '#FCFAF7'].map(parseHex);
    const solved = reach(parseHex('#94A3B8'), backgrounds, 4.6, -1);
    for (const bg of backgrounds) expect(contrast(solved, bg)).toBeGreaterThanOrEqual(4.6);
  });
  it('reach() returns the input when it already passes', () => {
    expect(hex(reach(parseHex('#1C1C1E'), [WHITE], 7, -1))).toBe('#1C1C1E');
  });
  it('reach() stops inside the lightness clamp', () => {
    const solved = toOklch(reach(parseHex('#777777'), [parseHex('#777777')], 21, 1));
    expect(solved.l).toBeLessThanOrEqual(0.99);
  });
});
