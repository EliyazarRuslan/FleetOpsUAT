/**
 * Sketch plan drawing model (SAS step 5, spec 2026-10-23 §4): finger strokes,
 * an eraser, and car / arrow stamps on a grid like the paper form's. Pure and
 * immutable — every edit returns a new model, so undo is "drop the last
 * element" and a resize simply replays. Coordinates are normalised 0..1 so the
 * same drawing renders at any canvas size. Colours are passed in by the
 * caller (read from the design tokens), never hard-coded here.
 */
export type Tool = 'pen' | 'eraser' | 'car' | 'arrow';
export type StrokeMode = 'pen' | 'eraser';
export type StampShape = 'car' | 'arrow';

export interface Point { x: number; y: number }

export interface StrokeElement { kind: 'stroke'; mode: StrokeMode; points: Point[] }
export interface StampElement { kind: 'stamp'; shape: StampShape; x: number; y: number; rotation: number; label?: string }
export type SketchElement = StrokeElement | StampElement;

export interface SketchModel { elements: readonly SketchElement[] }

export interface SketchColours { ink: string; grid: string; background: string }

/** The subset of CanvasRenderingContext2D the renderer uses. */
export type SketchCtx = Pick<CanvasRenderingContext2D,
  'fillRect' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke' | 'fill' | 'arc' | 'closePath' | 'save' | 'restore'
  | 'translate' | 'rotate' | 'fillText' | 'strokeRect'
> & {
  fillStyle: CanvasRenderingContext2D['fillStyle'];
  strokeStyle: CanvasRenderingContext2D['strokeStyle'];
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
};

const MIN_STEP = 0.003;
const GRID_COLUMNS = 24;
const PEN_WIDTH = 3;
const ERASER_WIDTH = 18;
const CAR_W = 0.12;
const CAR_H = 0.06;
const ARROW_LEN = 0.12;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const norm = (p: Point): Point => ({ x: clamp(p.x), y: clamp(p.y) });

export function emptySketch(): SketchModel {
  return { elements: [] };
}

export const clear = emptySketch;

export function isBlank(model: SketchModel): boolean {
  return model.elements.length === 0;
}

export function beginStroke(model: SketchModel, mode: StrokeMode, point: Point): SketchModel {
  return { elements: [...model.elements, { kind: 'stroke', mode, points: [norm(point)] }] };
}

/** Adds a point to the open (last) stroke; no-op when the last element is a stamp. */
export function extendStroke(model: SketchModel, point: Point): SketchModel {
  const last = model.elements.at(-1);
  if (!last || last.kind !== 'stroke') return model;
  const p = norm(point);
  const prev = last.points.at(-1);
  if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < MIN_STEP) return model;
  return { elements: [...model.elements.slice(0, -1), { ...last, points: [...last.points, p] }] };
}

/** "A", "B", … for the next car placed (Z then AA-style is not needed: capped at Z). */
export function nextCarLabel(model: SketchModel): string {
  const cars = model.elements.filter((e) => e.kind === 'stamp' && e.shape === 'car').length;
  return String.fromCharCode(65 + Math.min(cars, 25));
}

export function addStamp(model: SketchModel, shape: StampShape, point: Point): SketchModel {
  const p = norm(point);
  const stamp: StampElement = { kind: 'stamp', shape, x: p.x, y: p.y, rotation: 0, ...(shape === 'car' ? { label: nextCarLabel(model) } : {}) };
  return { elements: [...model.elements, stamp] };
}

/** Turns the most recently placed stamp by 45°. */
export function rotateLastStamp(model: SketchModel): SketchModel {
  const index = model.elements.findLastIndex((e) => e.kind === 'stamp');
  if (index < 0) return model;
  const stamp = model.elements[index] as StampElement;
  const next = { ...stamp, rotation: (stamp.rotation + 45) % 360 };
  return { elements: model.elements.map((e, i) => (i === index ? next : e)) };
}

export function hasStamp(model: SketchModel): boolean {
  return model.elements.some((e) => e.kind === 'stamp');
}

export function undo(model: SketchModel): SketchModel {
  return { elements: model.elements.slice(0, -1) };
}

function drawGrid(ctx: SketchCtx, width: number, height: number, colour: string): void {
  const cell = width / GRID_COLUMNS;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = cell; x < width; x += cell) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = cell; y < height; y += cell) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
}

function drawStroke(ctx: SketchCtx, s: StrokeElement, width: number, height: number, colours: SketchColours): void {
  const colour = s.mode === 'pen' ? colours.ink : colours.background;
  const lineWidth = s.mode === 'pen' ? PEN_WIDTH : ERASER_WIDTH;
  const [first, ...rest] = s.points;
  if (!first) return;
  if (rest.length === 0) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(first.x * width, first.y * height, lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.strokeStyle = colour;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(first.x * width, first.y * height);
  for (const p of rest) ctx.lineTo(p.x * width, p.y * height);
  ctx.stroke();
}

/** Car seen from above: body outline, a front bar, and its letter. Drawn around the origin. */
function drawCar(ctx: SketchCtx, width: number, label: string | undefined, colours: SketchColours): void {
  const w = CAR_W * width;
  const h = CAR_H * width;
  ctx.fillStyle = colours.background;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = colours.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.fillStyle = colours.ink;
  ctx.fillRect(w / 2 - w * 0.12, -h / 2, w * 0.12, h);
  if (!label) return;
  ctx.font = `bold ${Math.round(h * 0.6)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, 0);
}

/** Arrow pointing along +x: shaft and a filled head. */
function drawArrow(ctx: SketchCtx, width: number, colours: SketchColours): void {
  const len = ARROW_LEN * width;
  const head = len * 0.3;
  ctx.strokeStyle = colours.ink;
  ctx.fillStyle = colours.ink;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-len / 2, 0);
  ctx.lineTo(len / 2 - head, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(len / 2, 0);
  ctx.lineTo(len / 2 - head, -head / 2);
  ctx.lineTo(len / 2 - head, head / 2);
  ctx.closePath();
  ctx.fill();
}

function drawStamp(ctx: SketchCtx, s: StampElement, width: number, height: number, colours: SketchColours): void {
  ctx.save();
  ctx.translate(s.x * width, s.y * height);
  ctx.rotate((s.rotation * Math.PI) / 180);
  if (s.shape === 'car') drawCar(ctx, width, s.label, colours);
  else drawArrow(ctx, width, colours);
  ctx.restore();
}

/** Paint the whole sketch: background, grid, then every element in order. */
export function drawSketch(ctx: SketchCtx, model: SketchModel, width: number, height: number, colours: SketchColours): void {
  ctx.fillStyle = colours.background;
  ctx.fillRect(0, 0, width, height);
  drawGrid(ctx, width, height, colours.grid);
  for (const el of model.elements) {
    if (el.kind === 'stroke') drawStroke(ctx, el, width, height, colours);
    else drawStamp(ctx, el, width, height, colours);
  }
}
