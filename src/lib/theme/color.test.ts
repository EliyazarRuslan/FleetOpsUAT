import { describe, expect, it } from 'vitest';
import { boundedColor, contrast, hex, mix, oklch, parseHex, reach, toOklch } from './color';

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
  it('round-trips the sRGB grid exactly, including every primary, secondary, black and white', () => {
    // The eight corners of this grid include all six saturated colours and both extremes.
    const levels = [0, 51, 102, 153, 204, 255];
    for (const r of levels) {
      for (const g of levels) {
        for (const b of levels) {
          const value = hex([r, g, b]);
          const { l, c, h } = toOklch(parseHex(value));
          expect.soft(hex(oklch(l, c, h)), value).toBe(value);
        }
      }
    }
  });
  it('maps an out-of-gamut colour by lowering chroma only', () => {
    const mapped = toOklch(oklch(0.7, 0.4, 150));
    expect(mapped.l).toBeCloseTo(0.7, 2);
    expect(mapped.c).toBeLessThan(0.4);
  });
  it('keeps the reported dark yellow chromatic and within 12 degrees of 90', () => {
    const mapped = toOklch(oklch(0.06, 0.15, 90));
    expect(mapped.c).toBeGreaterThan(0.01);
    expect(Math.abs(mapped.h - 90)).toBeLessThanOrEqual(12);
  });
  it.each([0.04, 0.06, 0.08, 0.12, 0.2])('keeps chromatic hues near black at L=%s', (l) => {
    for (let h = 0; h < 360; h += 30) {
      for (const c of [0.05, 0.1, 0.15, 0.2, 0.25]) {
        const mapped = toOklch(oklch(l, c, h));
        if (mapped.c <= 0.01) continue;
        const delta = Math.abs(mapped.h - h);
        expect(Math.min(delta, 360 - delta), `C=${c} h=${h}`).toBeLessThanOrEqual(12);
      }
    }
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
  it('reach() searches the full lightness range for high contrast', () => {
    const solved = reach(parseHex('#0A0A0A'), [BLACK], 19, 1);
    expect(contrast(solved, BLACK)).toBeGreaterThanOrEqual(19);
  });
  it('reach() leaves white unchanged when lightening', () => {
    expect(reach(WHITE, [WHITE], 21, 1)).toEqual(WHITE);
  });
  it('reach() leaves black unchanged when darkening', () => {
    expect(reach(BLACK, [BLACK], 21, -1)).toEqual(BLACK);
  });
  it('allows 20 lightness corrections but fails when a 21st is needed', () => {
    // For neutral grey, L=0.053 rounds to black and L=0.054 to the first non-black shade.
    expect(boundedColor(0.034, 0, 0)).toEqual([1, 1, 1]);
    expect(() => boundedColor(0.033, 0, 0)).toThrow('Lightness clamp not reachable');
  });
  it('reach() stops inside the lightness clamp', () => {
    const solved = toOklch(reach(parseHex('#777777'), [parseHex('#777777')], 21, 1));
    expect(solved.l).toBeLessThanOrEqual(0.99);
  });
});
