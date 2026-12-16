import { describe, expect, it, vi } from 'vitest';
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
  it('keeps the hue of chromatic colours near black when reducing chroma', () => {
    for (let h = 0; h < 360; h += 30) {
      for (const c of [0.05, 0.1, 0.15, 0.2, 0.25]) {
        const mapped = toOklch(oklch(0.08, c, h));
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
  it('reach() throws if rounding still violates the clamp after 20 corrections', () => {
    // Force the initial RGB triple and 20 corrections to black, then allow recovery.
    const round = Math.round;
    let channels = 0;
    const rounding = vi.spyOn(Math, 'round').mockImplementation((n) => ++channels <= 21 * 3 ? 0 : round(n));
    try {
      expect(() => reach(parseHex('#777777'), [WHITE], 21, -1)).toThrow('Lightness clamp not reachable');
      expect(channels).toBe(21 * 3);
    } finally {
      rounding.mockRestore();
    }
  });
  it('reach() stops inside the lightness clamp', () => {
    const solved = toOklch(reach(parseHex('#777777'), [parseHex('#777777')], 21, 1));
    expect(solved.l).toBeLessThanOrEqual(0.99);
  });
});
