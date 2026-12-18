import { describe, expect, it } from 'vitest';
import { clampBox, defaultBox, displayedBox, isNearDefault, storedBox } from './defaultBox';

const page = { width: 595.44, height: 842.4 };
const hirer = { x: 318, y: 570, w: 166, h: 110 };

describe('Hirer placement', () => {
  it('matches the measured A4 box', () => {
    expect(defaultBox(page)).toEqual(hirer);
  });

  it('scales each axis independently on Letter', () => {
    const box = defaultBox({ width: 612, height: 792 });
    expect(box.x).toBeCloseTo(318 * 612 / 595.44);
    expect(box.w).toBeCloseTo(166 * 612 / 595.44);
    expect(box.y).toBeCloseTo(570 * 792 / 842.4);
    expect(box.h).toBeCloseTo(110 * 792 / 842.4);
  });

  it('fits the dimensions before clamping the origin', () => {
    const bounds = { width: 400, height: 300 };
    expect(clampBox({ x: 398, y: 295, w: 1, h: 2 }, bounds)).toEqual({ x: 340, y: 276, w: 60, h: 24 });
    expect(clampBox({ x: -20, y: -70, w: 800, h: 400 }, bounds)).toEqual({ x: 0, y: 0, w: 400, h: 300 });
    expect(clampBox(hirer, { width: 30, height: 20 })).toEqual({ x: 0, y: 0, w: 30, h: 20 });
  });

  it('checks all four edges with an inclusive 40 pt tolerance', () => {
    expect(isNearDefault({ ...hirer, x: 358, y: 530 }, page)).toBe(true);
    expect(isNearDefault({ ...hirer, x: 338, w: 187 }, page)).toBe(false);
    expect(isNearDefault({ ...hirer, y: 590, h: 131 }, page)).toBe(false);
    expect(isNearDefault({ ...hirer, x: 277, w: 207 }, page)).toBe(false);
    expect(isNearDefault({ ...hirer, y: 529, h: 151 }, page)).toBe(false);
  });
});

describe('rotation helpers', () => {
  const d = { x: 318, y: 570, w: 166, h: 110 };
  it.each([0, 90, 180, 270])('storedBox inverts displayedBox at %i degrees', angle => {
    const [width, height] = angle % 180 === 0 ? [595.44, 842.4] : [842.4, 595.44];
    expect(displayedBox(storedBox(d, width, height, angle), width, height, angle)).toEqual(d);
  });
});
