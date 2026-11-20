// The unfolded sheet: every exterior view of a vehicle on one drawing, laid
// out the way a paper voucher prints it — front above the plan, rear below,
// the two flanks standing on either side with their wheels pointing outward.
//
// A mark is still stored as (view, x, y) in its own view's 0–1 space; the
// sheet is only a layout. These helpers convert between a view's space and the
// sheet's 0–1 space. Pure — the mobile canvas and any other renderer share it.
import type { DiagramView } from '../types';
import type { DiagramDef, DiagramViewDef } from './types';

/** Quarter turns applied to a view on the sheet (clockwise positive). */
export type SheetRotation = 0 | 90 | -90;

/** One view placed on the sheet. `x/y/w/h` is its box in sheet units, after rotation. */
export interface SheetPlacement {
  view: DiagramView;
  def: DiagramViewDef;
  rotation: SheetRotation;
  /** Sheet units per view unit. */
  scale: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SheetLabel {
  view: DiagramView;
  /** Anchor point in sheet 0–1 space. */
  x: number;
  y: number;
  align: 'start' | 'center' | 'end';
}

export interface SheetLayout {
  w: number;
  h: number;
  placements: readonly SheetPlacement[];
  labels: readonly SheetLabel[];
}

export interface ViewPoint {
  view: DiagramView;
  x: number;
  y: number;
}

const PAD = 24;
const GAP = 16;
/** Column width / middle-row height: a plan view at full size. */
const COL = 200;
const MID = 400;
/** Height of the front and rear rows. */
const END = 176;

interface Cell { x: number; y: number; w: number; h: number }

/** Fit a view into a cell, centred, keeping its proportions. */
function place(def: DiagramViewDef, rotation: SheetRotation, cell: Cell): SheetPlacement {
  const turned = rotation !== 0;
  const srcW = turned ? def.viewBox.h : def.viewBox.w;
  const srcH = turned ? def.viewBox.w : def.viewBox.h;
  const scale = Math.min(cell.w / srcW, cell.h / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  return { view: def.view, def, rotation, scale, x: cell.x + (cell.w - w) / 2, y: cell.y + (cell.h - h) / 2, w, h };
}

/** Front / left · top · right / rear on one sheet. */
export function exteriorSheet(diagram: DiagramDef): SheetLayout {
  const w = PAD * 2 + COL * 3 + GAP * 2;
  const h = PAD * 2 + END * 2 + MID + GAP * 2;
  const col = [PAD, PAD + COL + GAP, PAD + (COL + GAP) * 2];
  const row = [PAD, PAD + END + GAP, PAD + END + GAP + MID + GAP];
  const v = diagram.views;
  const placements = [
    place(v.FRONT, 0, { x: col[1], y: row[0], w: COL, h: END }),
    // Front of the vehicle up, wheels outward — matching the plan between them.
    place(v.LEFT, 90, { x: col[0], y: row[1], w: COL, h: MID }),
    place(v.TOP, 0, { x: col[1], y: row[1], w: COL, h: MID }),
    place(v.RIGHT, -90, { x: col[2], y: row[1], w: COL, h: MID }),
    place(v.REAR, 0, { x: col[1], y: row[2], w: COL, h: END }),
  ];
  const mid = (i: number) => (col[i] + COL / 2) / w;
  const labels: SheetLabel[] = [
    { view: 'FRONT', x: (col[0] + COL) / w, y: (row[0] + END / 2) / h, align: 'end' },
    { view: 'LEFT', x: mid(0), y: (row[2] + GAP) / h, align: 'center' },
    { view: 'RIGHT', x: mid(2), y: (row[2] + GAP) / h, align: 'center' },
    { view: 'REAR', x: (col[0] + COL) / w, y: (row[2] + END / 2) / h, align: 'end' },
  ];
  return { w, h, placements, labels };
}

/** A sheet holding one view at its own size (the interior). */
export function singleSheet(def: DiagramViewDef): SheetLayout {
  const { w, h } = def.viewBox;
  return { w, h, placements: [{ view: def.view, def, rotation: 0, scale: 1, x: 0, y: 0, w, h }], labels: [] };
}

/** SVG `transform` that draws a view's own paths in its place on the sheet. */
export function placementTransform(p: SheetPlacement): string {
  const s = p.scale;
  if (p.rotation === 90) return `matrix(0 ${s} ${-s} 0 ${p.x + p.w} ${p.y})`;
  if (p.rotation === -90) return `matrix(0 ${-s} ${s} 0 ${p.x} ${p.y + p.h})`;
  return `matrix(${s} 0 0 ${s} ${p.x} ${p.y})`;
}

/** A view's 0–1 point → fraction of its box on the sheet. */
function toBox(rotation: SheetRotation, x: number, y: number): { u: number; v: number } {
  if (rotation === 90) return { u: 1 - y, v: x };
  if (rotation === -90) return { u: y, v: 1 - x };
  return { u: x, v: y };
}

/** Inverse of {@link toBox}. */
function fromBox(rotation: SheetRotation, u: number, v: number): { x: number; y: number } {
  if (rotation === 90) return { x: v, y: 1 - u };
  if (rotation === -90) return { x: 1 - v, y: u };
  return { x: u, y: v };
}

export function placementOf(layout: SheetLayout, view: DiagramView): SheetPlacement | null {
  return layout.placements.find((p) => p.view === view) ?? null;
}

/** A mark's own (view, x, y) → the sheet's 0–1 space; null when the view is not on this sheet. */
export function viewToSheet(layout: SheetLayout, point: ViewPoint): { x: number; y: number } | null {
  const p = placementOf(layout, point.view);
  if (!p) return null;
  const { u, v } = toBox(p.rotation, point.x, point.y);
  return { x: (p.x + u * p.w) / layout.w, y: (p.y + v * p.h) / layout.h };
}

/**
 * A sheet 0–1 point in one view's own space. Not clamped: outside the view's
 * box the result falls outside 0–1, which the caller clamps or rejects.
 */
export function sheetToViewIn(layout: SheetLayout, view: DiagramView, sx: number, sy: number): ViewPoint | null {
  const p = placementOf(layout, view);
  if (!p) return null;
  const { x, y } = fromBox(p.rotation, (sx * layout.w - p.x) / p.w, (sy * layout.h - p.y) / p.h);
  return { view, x, y };
}

/** Distance in sheet units from a point to a placement's box (0 inside). */
function distanceTo(p: SheetPlacement, px: number, py: number): number {
  const dx = Math.max(p.x - px, 0, px - (p.x + p.w));
  const dy = Math.max(p.y - py, 0, py - (p.y + p.h));
  return Math.hypot(dx, dy);
}

/**
 * The view under a sheet 0–1 point, with the point in that view's space
 * (clamped to it). `reach` is how far outside a view's box, in sheet units,
 * a point still counts as that view; pass Infinity to always get the nearest.
 */
export function sheetToView(layout: SheetLayout, sx: number, sy: number, reach = 0): ViewPoint | null {
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) return null;
  const px = sx * layout.w;
  const py = sy * layout.h;
  let best: SheetPlacement | null = null;
  let bestDistance = Infinity;
  for (const p of layout.placements) {
    const d = distanceTo(p, px, py);
    if (d < bestDistance) {
      best = p;
      bestDistance = d;
    }
  }
  if (!best || bestDistance > reach) return null;
  const point = sheetToViewIn(layout, best.view, sx, sy);
  if (!point) return null;
  const unit = (n: number) => Math.min(1, Math.max(0, n));
  return { view: point.view, x: unit(point.x), y: unit(point.y) };
}
