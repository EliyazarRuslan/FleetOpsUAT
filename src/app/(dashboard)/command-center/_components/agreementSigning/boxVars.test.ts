// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { boxPx, setBoxVars } from './boxVars';

const a4 = { x: 318, y: 570, w: 166, h: 110 };

describe('boxVars', () => {
  it('converts points to top-left pixels at scale 1.5', () => {
    expect(boxPx(a4, 842.4, 1.5)).toEqual({ left: 477, top: (842.4 - 680) * 1.5, width: 249, height: 165 });
  });

  it('writes the four custom properties through the CSSOM', () => {
    const el = document.createElement('div');
    expect(setBoxVars(el, a4, 842.4, 1.5)).toBe(true);
    expect(el.style.getPropertyValue('--box-x')).toBe('477px');
    expect(el.style.getPropertyValue('--box-y')).toBe('243.6px');
    expect(el.style.getPropertyValue('--box-w')).toBe('249px');
    expect(el.style.getPropertyValue('--box-h')).toBe('165px');
  });

  it.each([
    [{ ...a4, x: Number.NaN }, 1.5],
    [a4, 0],
    [{ ...a4, w: 0 }, 1],
  ])('writes nothing for invalid input %#', (box, scale) => {
    const el = document.createElement('div');
    expect(setBoxVars(el, box, 842.4, scale)).toBe(false);
    expect(el.style.length).toBe(0);
  });
});
