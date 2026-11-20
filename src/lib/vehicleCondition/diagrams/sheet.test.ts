import { describe, expect, it } from 'vitest';
import { DIAGRAMS } from './index';
import { exteriorSheet, placementOf, placementTransform, sheetToView, sheetToViewIn, singleSheet, viewToSheet } from './sheet';
import type { DiagramView } from '../types';

const EXTERIOR: DiagramView[] = ['FRONT', 'LEFT', 'TOP', 'RIGHT', 'REAR'];

describe.each(Object.values(DIAGRAMS))('exterior sheet — $type', (diagram) => {
  const sheet = exteriorSheet(diagram);

  it('carries the five exterior views, none overlapping, all inside the sheet', () => {
    expect(sheet.placements.map((p) => p.view)).toEqual(EXTERIOR);
    for (const p of sheet.placements) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x + p.w).toBeLessThanOrEqual(sheet.w);
      expect(p.y + p.h).toBeLessThanOrEqual(sheet.h);
    }
    const overlap = sheet.placements.some((a, i) =>
      sheet.placements.slice(i + 1).some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
    expect(overlap).toBe(false);
  });

  it('a stored mark survives the trip to the sheet and back, in every view', () => {
    for (const view of EXTERIOR) {
      const at = viewToSheet(sheet, { view, x: 0.2, y: 0.7 });
      expect(at).not.toBeNull();
      const back = sheetToView(sheet, at!.x, at!.y);
      expect(back?.view).toBe(view);
      expect(back!.x).toBeCloseTo(0.2, 6);
      expect(back!.y).toBeCloseTo(0.7, 6);
    }
  });

  it('the interior is not on the exterior sheet', () => {
    expect(viewToSheet(sheet, { view: 'INTERIOR', x: 0.5, y: 0.5 })).toBeNull();
  });
});

describe('sheet orientation (car)', () => {
  const sheet = exteriorSheet(DIAGRAMS.CAR);
  const at = (view: DiagramView, x: number, y: number) => viewToSheet(sheet, { view, x, y })!;

  it('lays the views out front / left · top · right / rear', () => {
    const c = (view: DiagramView) => at(view, 0.5, 0.5);
    expect(c('FRONT').y).toBeLessThan(c('TOP').y);
    expect(c('REAR').y).toBeGreaterThan(c('TOP').y);
    expect(c('LEFT').x).toBeLessThan(c('TOP').x);
    expect(c('RIGHT').x).toBeGreaterThan(c('TOP').x);
  });

  it('stands both flanks nose up with the wheels pointing outward', () => {
    // LEFT is drawn nose to the image left, wheels down; RIGHT is its mirror.
    expect(at('LEFT', 0, 0.5).y).toBeLessThan(at('LEFT', 1, 0.5).y);
    expect(at('LEFT', 0.5, 1).x).toBeLessThan(at('LEFT', 0.5, 0).x);
    expect(at('RIGHT', 1, 0.5).y).toBeLessThan(at('RIGHT', 0, 0.5).y);
    expect(at('RIGHT', 0.5, 1).x).toBeGreaterThan(at('RIGHT', 0.5, 0).x);
  });

  it('the drawing transform agrees with the point mapping', () => {
    for (const view of EXTERIOR) {
      const p = placementOf(sheet, view)!;
      const [a, b, c, d, e, f] = placementTransform(p).slice(7, -1).split(' ').map(Number);
      const { w, h } = p.def.viewBox;
      const drawn = { x: (a * 0.2 * w + c * 0.7 * h + e) / sheet.w, y: (b * 0.2 * w + d * 0.7 * h + f) / sheet.h };
      expect(drawn.x).toBeCloseTo(at(view, 0.2, 0.7).x, 6);
      expect(drawn.y).toBeCloseTo(at(view, 0.2, 0.7).y, 6);
    }
  });

  it('a point between the drawings belongs to no view unless reach allows it', () => {
    expect(sheetToView(sheet, 0.02, 0.02)).toBeNull();
    expect(sheetToView(sheet, 0.02, 0.02, Infinity)?.view).toBe('LEFT');
    expect(sheetToView(sheet, Number.NaN, 0.5)).toBeNull();
  });

  it('a point outside a view reads outside 0–1 in that view’s own space', () => {
    const far = sheetToViewIn(sheet, 'TOP', 0, 0)!;
    expect(far.x).toBeLessThan(0);
    expect(far.y).toBeLessThan(0);
  });
});

describe('single-view sheet', () => {
  it('is the view itself', () => {
    const sheet = singleSheet(DIAGRAMS.CAR.views.INTERIOR);
    expect(viewToSheet(sheet, { view: 'INTERIOR', x: 0.3, y: 0.6 })).toEqual({ x: 0.3, y: 0.6 });
    expect(sheetToView(sheet, 0.3, 0.6)).toEqual({ view: 'INTERIOR', x: 0.3, y: 0.6 });
    expect(sheet.labels).toEqual([]);
  });
});
