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

export const defaultDisplayBox = (page: PageInfo): Box => defaultBox(displaySize(page));
export const toDisplay = (box: Box, page: PageInfo): Box => displayedBox(box, page.width, page.height, page.rotate);
export const toStored = (box: Box, page: PageInfo): Box => storedBox(box, page.width, page.height, page.rotate);

/** Applies a drag of (dx, dy) points (y up) to one handle of `start`. */
export function dragBox(start: Box, handle: Handle, dx: number, dy: number): Box {
  const { x, y, w, h } = start;
  switch (handle) {
    case 'move': return { x: x + dx, y: y + dy, w, h };
    case 'nw': return { x: x + dx, y, w: w - dx, h: h + dy };
    case 'ne': return { x, y, w: w + dx, h: h + dy };
    case 'sw': return { x: x + dx, y: y + dy, w: w - dx, h: h - dy };
    case 'se': return { x, y: y + dy, w: w + dx, h: h - dy };
  }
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

const round2 = (n: number) => Math.round(n * 100) / 100;
export const roundBox = (b: Box): Box => ({ x: round2(b.x), y: round2(b.y), w: round2(b.w), h: round2(b.h) });
