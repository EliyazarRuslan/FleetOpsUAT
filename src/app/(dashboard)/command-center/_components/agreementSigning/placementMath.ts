/**
 * Placement in displayed (upright) page points. The preview is upright; the
 * server stores boxes unrotated, so convert at the edges.
 */
import { clampBox, defaultBox, displayedBox, storedBox, type Box } from '@/lib/agreementSigning/box';
import type { PageInfo } from './types';

export type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se';
export const STEP = 2;
export const BIG_STEP = 10;

const quarter = (page: PageInfo) => page.rotate === 90 || page.rotate === 270;

export function displaySize(page: PageInfo) {
  return quarter(page) ? { width: page.height, height: page.width } : { width: page.width, height: page.height };
}

/** The printed values sit up to ~107 pt under the box on A4: keep that room on the page. */
export function textRoom(page: PageInfo): number {
  return 112 * (displaySize(page).height / 842.4);
}

/** Keeps the box on the page, at least 60 × 24 pt, with room for the printed lines underneath. */
export function clampDisplayBox(box: Box, page: PageInfo): Box {
  const size = displaySize(page);
  const room = Math.min(textRoom(page), size.height / 2);
  const inner = clampBox({ ...box, y: box.y - room }, { width: size.width, height: size.height - room });
  return { ...inner, y: inner.y + room };
}

export const MIN_W = 60;
export const MIN_H = 24;

export const defaultDisplayBox = (page: PageInfo): Box => clampDisplayBox(defaultBox(displaySize(page)), page);
export const toDisplay = (box: Box, page: PageInfo): Box => displayedBox(box, page.width, page.height, page.rotate);
export const toStored = (box: Box, page: PageInfo): Box => storedBox(box, page.width, page.height, page.rotate);

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), Math.max(lo, hi));

/**
 * Applies a drag of (dx, dy) points (y up) to one handle of `start` on `page`.
 * A corner moves only its own two edges: the opposite corner stays put, and the
 * dragged edges stop at the page (and the text room) and at the minimum size.
 */
export function dragBox(start: Box, handle: Handle, dx: number, dy: number, page: PageInfo): Box {
  if (handle === 'move') return clampDisplayBox({ ...start, x: start.x + dx, y: start.y + dy }, page);
  const size = displaySize(page);
  const floor = Math.min(textRoom(page), size.height / 2);
  let left = start.x;
  let right = start.x + start.w;
  let bottom = start.y;
  let top = start.y + start.h;
  if (handle === 'nw' || handle === 'sw') left = clamp(left + dx, 0, right - MIN_W);
  else right = clamp(right + dx, left + MIN_W, size.width);
  if (handle === 'nw' || handle === 'ne') top = clamp(top + dy, bottom + MIN_H, size.height);
  else bottom = clamp(bottom + dy, floor, top - MIN_H);
  return { x: left, y: bottom, w: right - left, h: top - bottom };
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
};

/** Arrow-key nudge: 2 pt, Shift 10 pt. Null for other keys. */
export function nudge(box: Box, key: string, shift: boolean): Box | null {
  const dir = ARROWS[key];
  if (!dir) return null;
  const step = shift ? BIG_STEP : STEP;
  return { ...box, x: box.x + dir[0] * step, y: box.y + dir[1] * step };
}

const round2 = (n: number) => Math.round(n * 100) / 100 || 0;
export const roundBox = (b: Box): Box => ({ x: round2(b.x), y: round2(b.y), w: round2(b.w), h: round2(b.h) });
