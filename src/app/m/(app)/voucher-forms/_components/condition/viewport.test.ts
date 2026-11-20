import { describe, expect, it } from 'vitest';
import { clampViewport, IDENTITY, panBy, pinchTo, projectToWindow, visibleBox, windowToDiagram } from './viewport';

describe('viewport', () => {
  it('shows the whole view at 1×', () => {
    expect(visibleBox({ w: 400, h: 200 }, IDENTITY)).toEqual({ x: 0, y: 0, w: 400, h: 200 });
  });

  it('clamps scale to 1–6 and keeps the window on the drawing', () => {
    expect(clampViewport({ scale: 9, cx: 0, cy: 1 })).toEqual({ scale: 6, cx: 1 / 12, cy: 11 / 12 });
    expect(clampViewport({ scale: 0.2, cx: 0.9, cy: 0.1 })).toEqual(IDENTITY);
  });

  it('projects and unprojects consistently when zoomed', () => {
    const vp = { scale: 2, cx: 0.4, cy: 0.5 };
    const { fx, fy } = projectToWindow(vp, 0.3, 0.6);
    expect(fx).toBeCloseTo(0.3);
    expect(fy).toBeCloseTo(0.7);
    const back = windowToDiagram(vp, fx, fy);
    expect(back.x).toBeCloseTo(0.3);
    expect(back.y).toBeCloseTo(0.6);
  });

  it('pinch keeps the grabbed point under the fingers', () => {
    const vp = pinchTo({ x: 0.3, y: 0.4 }, 2, 0.5, 0.5);
    expect(vp).toMatchObject({ scale: 2, cx: 0.3, cy: 0.4 });
    const p = windowToDiagram(vp, 0.5, 0.5);
    expect(p.x).toBeCloseTo(0.3);
  });

  it('pans by pixels, never past the edge', () => {
    const vp = { scale: 2, cx: 0.5, cy: 0.5 };
    expect(panBy(vp, -100, 0, 400, 200).cx).toBeCloseTo(0.625);
    expect(panBy(vp, 10_000, 0, 400, 200).cx).toBeCloseTo(0.25);
    expect(panBy(vp, 5, 5, 0, 0)).toBe(vp);
  });
});
