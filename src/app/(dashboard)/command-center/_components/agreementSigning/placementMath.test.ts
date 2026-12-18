import { describe, expect, it } from 'vitest';
import { clampDisplayBox, defaultDisplayBox, dragBox, nudge, textRoom, toDisplay, toStored } from './placementMath';

const a4 = { width: 595.44, height: 842.4, cropX: 0, cropY: 0, rotate: 0 };
const turned = { width: 842.4, height: 595.44, cropX: 0, cropY: 0, rotate: 90 };
const box = { x: 318, y: 570, w: 166, h: 110 };

describe('placementMath', () => {
  it('defaults to the Hirer box on an upright A4 page', () => {
    expect(defaultDisplayBox(a4)).toEqual(box);
    expect(defaultDisplayBox(turned)).toEqual(box);
  });

  it('round-trips display and stored space on a rotated page', () => {
    expect(toDisplay(toStored(box, turned), turned)).toEqual(box);
    expect(toStored(box, turned)).not.toEqual(box);
  });

  it('keeps the box on the page with room for the printed lines', () => {
    expect(clampDisplayBox({ x: 590, y: 900, w: 166, h: 110 }, a4)).toEqual({ x: 595.44 - 166, y: 842.4 - 110, w: 166, h: 110 });
    expect(clampDisplayBox({ x: -5, y: 0, w: 166, h: 110 }, a4)).toMatchObject({ x: 0, y: textRoom(a4) });
    expect(clampDisplayBox({ x: 10, y: 300, w: 5, h: 5 }, a4)).toMatchObject({ w: 60, h: 24 });
  });

  it('moves 2 pt per arrow and 10 with Shift; y grows upward', () => {
    expect(nudge(box, 'ArrowRight', false)).toMatchObject({ x: 320, y: 570 });
    expect(nudge(box, 'ArrowUp', true)).toMatchObject({ x: 318, y: 580 });
    expect(nudge(box, 'Enter', false)).toBeNull();
  });

  it('resizes from each corner', () => {
    expect(dragBox(box, 'se', 10, -10)).toEqual({ x: 318, y: 560, w: 176, h: 120 });
    expect(dragBox(box, 'nw', -10, 10)).toEqual({ x: 308, y: 570, w: 176, h: 120 });
    expect(dragBox(box, 'move', 5, 5)).toEqual({ x: 323, y: 575, w: 166, h: 110 });
  });
});
