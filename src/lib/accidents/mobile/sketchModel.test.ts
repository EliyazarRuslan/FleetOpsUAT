import { describe, expect, it } from 'vitest';
import {
  addStamp, beginStroke, clear, drawSketch, emptySketch, extendStroke, isBlank, nextCarLabel, rotateLastStamp, undo,
  type SketchCtx,
} from './sketchModel';

const COLOURS = { ink: 'ink', grid: 'grid', background: 'bg' };

function fakeCtx() {
  const calls: Array<[string, ...unknown[]]> = [];
  const record = (name: string) => (...args: unknown[]) => { calls.push([name, ...args]); };
  const props: Record<string, unknown> = {};
  const ctx = new Proxy({} as SketchCtx, {
    get: (_t, key: string) => (key in props ? props[key] : record(key)),
    set: (_t, key: string, value) => { props[key] = value; calls.push([`set:${key}`, value]); return true; },
  });
  return { ctx, calls };
}

describe('sketch model', () => {
  it('starts blank and stays immutable', () => {
    const a = emptySketch();
    const b = beginStroke(a, 'pen', { x: 0.1, y: 0.1 });
    expect(isBlank(a)).toBe(true);
    expect(a.elements).toHaveLength(0);
    expect(isBlank(b)).toBe(false);
  });

  it('extends the open stroke, dropping points too close to the last', () => {
    let m = beginStroke(emptySketch(), 'pen', { x: 0.1, y: 0.1 });
    m = extendStroke(m, { x: 0.101, y: 0.1 });
    m = extendStroke(m, { x: 0.2, y: 0.2 });
    const s = m.elements[0];
    expect(s.kind === 'stroke' && s.points).toEqual([{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.2 }]);
  });

  it('extendStroke is a no-op when the last element is not a stroke', () => {
    const m = addStamp(emptySketch(), 'arrow', { x: 0.5, y: 0.5 });
    expect(extendStroke(m, { x: 0.9, y: 0.9 })).toBe(m);
  });

  it('clamps points into 0..1', () => {
    const m = beginStroke(emptySketch(), 'eraser', { x: -1, y: 2 });
    const s = m.elements[0];
    expect(s.kind === 'stroke' && s.points[0]).toEqual({ x: 0, y: 1 });
  });

  it('letters cars in placement order; arrows carry no label', () => {
    let m = addStamp(emptySketch(), 'car', { x: 0.2, y: 0.2 });
    m = addStamp(m, 'arrow', { x: 0.3, y: 0.3 });
    m = addStamp(m, 'car', { x: 0.4, y: 0.4 });
    expect(m.elements.map((e) => (e.kind === 'stamp' ? e.label ?? null : null))).toEqual(['A', null, 'B']);
    expect(nextCarLabel(m)).toBe('C');
  });

  it('rotates the last stamp by 45° (wrapping), ignoring strokes after it', () => {
    let m = addStamp(emptySketch(), 'car', { x: 0.2, y: 0.2 });
    for (let i = 0; i < 9; i += 1) m = rotateLastStamp(m);
    const st = m.elements[0];
    expect(st.kind === 'stamp' && st.rotation).toBe(45);
    m = beginStroke(m, 'pen', { x: 0.5, y: 0.5 });
    m = rotateLastStamp(m);
    const again = m.elements[0];
    expect(again.kind === 'stamp' && again.rotation).toBe(90);
    expect(rotateLastStamp(emptySketch())).toEqual(emptySketch());
  });

  it('undo removes the last element; clear empties', () => {
    let m = addStamp(emptySketch(), 'car', { x: 0.2, y: 0.2 });
    m = beginStroke(m, 'pen', { x: 0.5, y: 0.5 });
    expect(undo(m).elements).toHaveLength(1);
    expect(undo(emptySketch()).elements).toHaveLength(0);
    expect(isBlank(clear())).toBe(true);
  });
});

describe('drawSketch', () => {
  it('paints background, grid, then pen / eraser strokes and stamps with the given colours', () => {
    let m = beginStroke(emptySketch(), 'pen', { x: 0.1, y: 0.1 });
    m = extendStroke(m, { x: 0.5, y: 0.5 });
    m = beginStroke(m, 'eraser', { x: 0.2, y: 0.2 });
    m = extendStroke(m, { x: 0.3, y: 0.3 });
    m = addStamp(m, 'car', { x: 0.5, y: 0.5 });
    m = addStamp(m, 'arrow', { x: 0.7, y: 0.7 });
    const { ctx, calls } = fakeCtx();
    drawSketch(ctx, m, 400, 300, COLOURS);
    const names = calls.map((c) => c[0]);
    expect(calls[0]).toEqual(['set:fillStyle', 'bg']);
    expect(calls[1]).toEqual(['fillRect', 0, 0, 400, 300]);
    expect(calls).toContainEqual(['set:strokeStyle', 'grid']);
    expect(calls.filter((c) => c[0] === 'moveTo').length).toBeGreaterThan(24);
    expect(calls).toContainEqual(['set:lineWidth', 3]);
    expect(calls).toContainEqual(['set:lineWidth', 18]);
    expect(calls).toContainEqual(['fillText', 'A', 0, 0]);
    expect(names.filter((n) => n === 'save')).toHaveLength(2);
    expect(names.filter((n) => n === 'restore')).toHaveLength(2);
    expect(calls.some((c) => typeof c[1] === 'string' && /^#/.test(c[1] as string))).toBe(false);
  });

  it('a single-point stroke draws a dot', () => {
    const { ctx, calls } = fakeCtx();
    drawSketch(ctx, beginStroke(emptySketch(), 'pen', { x: 0.5, y: 0.5 }), 100, 100, COLOURS);
    expect(calls.some((c) => c[0] === 'arc')).toBe(true);
  });
});
