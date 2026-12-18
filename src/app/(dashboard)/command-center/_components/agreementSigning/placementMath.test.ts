import { describe, expect, it } from 'vitest';
import { clampDisplayBox, defaultDisplayBox, dragBox, nudge, roundBox, textRoom, toDisplay, toStored } from './placementMath';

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
    expect(dragBox(box, 'se', 10, -10, a4)).toEqual({ x: 318, y: 560, w: 176, h: 120 });
    expect(dragBox(box, 'nw', -10, 10, a4)).toEqual({ x: 308, y: 570, w: 176, h: 120 });
    expect(dragBox(box, 'ne', 10, 10, a4)).toEqual({ x: 318, y: 570, w: 176, h: 120 });
    expect(dragBox(box, 'sw', -10, -10, a4)).toEqual({ x: 308, y: 560, w: 176, h: 120 });
    expect(dragBox(box, 'move', 5, 5, a4)).toEqual({ x: 323, y: 575, w: 166, h: 110 });
  });

  it('keeps the opposite corner fixed past the minimum size', () => {
    // nw dragged far right and down: the right and bottom edges stay.
    expect(dragBox(box, 'nw', 500, -500, a4)).toEqual({ x: 484 - 60, y: 570, w: 60, h: 24 });
    // se dragged far left and up: the left and top edges stay.
    expect(dragBox(box, 'se', -500, 500, a4)).toEqual({ x: 318, y: 680 - 24, w: 60, h: 24 });
  });

  it('stops each dragged edge at the page and the text room', () => {
    expect(dragBox(box, 'nw', -1000, 1000, a4)).toEqual({ x: 0, y: 570, w: 484, h: 842.4 - 570 });
    expect(dragBox(box, 'se', 1000, -1000, a4)).toEqual({ x: 318, y: textRoom(a4), w: 595.44 - 318, h: 680 - textRoom(a4) });
    expect(dragBox(box, 'move', 1000, 0, a4)).toMatchObject({ x: 595.44 - 166, w: 166 });
  });

  it('round-trips display and stored space at 180 and 270 degrees', () => {
    const upside = { ...a4, rotate: 180 };
    const left = { ...turned, rotate: 270 };
    expect(roundBox(toDisplay(toStored(box, upside), upside))).toEqual(box);
    expect(roundBox(toDisplay(toStored(box, left), left))).toEqual(box);
  });

  it('never returns negative zero', () => {
    expect(Object.is(roundBox({ x: -0.0001, y: 1, w: 60, h: 24 }).x, 0)).toBe(true);
  });
});
