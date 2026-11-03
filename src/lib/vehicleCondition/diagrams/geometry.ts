// Path + zone helpers for the diagram registry. Everything emits absolute
// SVG path data using only M/L/C/Q/A/Z so pdf-lib and the browser agree.
//
// View conventions (front of vehicle):
// - LEFT: vehicle's left flank, front pointing to the image left.
// - RIGHT: mirror of LEFT (front to the image right).
// - FRONT: facing the nose — the vehicle's left is on the image RIGHT.
// - REAR: facing the tail — the vehicle's left is on the image left.
// - TOP / INTERIOR: plan view, front at the top, vehicle's left on image left.
//   Singapore is right-hand drive: the driver sits on the image right.
import type { DiagramZone } from './types';

export type Pt = readonly [number, number];

const r1 = (n: number): string => String(Math.round(n * 10) / 10);
const r4 = (n: number): number => Math.round(n * 10000) / 10000;

export function poly(points: readonly Pt[], close = true): string {
  const [first, ...rest] = points;
  const body = rest.map(([x, y]) => `L ${r1(x)} ${r1(y)}`).join(' ');
  return `M ${r1(first[0])} ${r1(first[1])} ${body}${close ? ' Z' : ''}`.replace(/\s+/g, ' ').trim();
}

export function line(x1: number, y1: number, x2: number, y2: number): string {
  return `M ${r1(x1)} ${r1(y1)} L ${r1(x2)} ${r1(y2)}`;
}

/** Rounded rectangle with quadratic corners. */
export function rrect(x: number, y: number, w: number, h: number, r: number): string {
  const k = Math.min(r, w / 2, h / 2);
  const p = (a: number, b: number) => `${r1(a)} ${r1(b)}`;
  return [
    `M ${p(x + k, y)}`, `L ${p(x + w - k, y)}`, `Q ${p(x + w, y)} ${p(x + w, y + k)}`,
    `L ${p(x + w, y + h - k)}`, `Q ${p(x + w, y + h)} ${p(x + w - k, y + h)}`,
    `L ${p(x + k, y + h)}`, `Q ${p(x, y + h)} ${p(x, y + h - k)}`,
    `L ${p(x, y + k)}`, `Q ${p(x, y)} ${p(x + k, y)}`, 'Z',
  ].join(' ');
}

export function circle(cx: number, cy: number, r: number): string {
  return `M ${r1(cx - r)} ${r1(cy)} A ${r1(r)} ${r1(r)} 0 1 0 ${r1(cx + r)} ${r1(cy)} A ${r1(r)} ${r1(r)} 0 1 0 ${r1(cx - r)} ${r1(cy)} Z`;
}

/** Number of numeric params per absolute command. */
const ARITY: Record<string, number> = { M: 2, L: 2, C: 6, Q: 4, A: 7, Z: 0 };

/**
 * Mirror an absolute path horizontally inside a box of the given width
 * (x → width − x). Arc sweep flags and rotations flip so curves stay put.
 * Only M/L/C/Q/A/Z are supported; anything else throws.
 */
export function mirrorPathX(path: string, width: number): string {
  const tokens = path.match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const cmd = tokens[i++];
    const arity = ARITY[cmd];
    if (arity === undefined) throw new Error(`mirrorPathX: unsupported command "${cmd}"`);
    out.push(cmd);
    if (arity === 0) continue;
    do {
      const n = tokens.slice(i, i + arity).map(Number);
      if (n.length < arity || n.some(Number.isNaN)) throw new Error(`mirrorPathX: bad params for "${cmd}"`);
      i += arity;
      const m = cmd === 'A'
        ? [n[0], n[1], -n[2], n[3], n[4] ? 0 : 1, width - n[5], n[6]]
        : n.map((v, k) => (k % 2 === 0 ? width - v : v));
      out.push(m.map((v) => r1(v === 0 ? 0 : v)).join(' '));
    } while (i < tokens.length && !/[A-Za-z]/.test(tokens[i]));
  }
  return out.join(' ');
}

/** Zone from viewBox-unit points, normalised to 0–1 (clamped, 4 dp). */
export function zone(id: string, label: string, points: readonly Pt[], w: number, h: number): DiagramZone {
  const clamp = (v: number) => Math.min(1, Math.max(0, r4(v)));
  return { id, label, polygon: points.map(([x, y]) => [clamp(x / w), clamp(y / h)] as const) };
}

export function boxZone(id: string, label: string, x0: number, y0: number, x1: number, y1: number, w: number, h: number): DiagramZone {
  return zone(id, label, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], w, h);
}

/** Octagon approximating a circle — good enough for a tap target. */
export function circleZone(id: string, label: string, cx: number, cy: number, r: number, w: number, h: number): DiagramZone {
  const pts: Pt[] = Array.from({ length: 8 }, (_, k) => {
    const a = (Math.PI / 4) * k + Math.PI / 8;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
  return zone(id, label, pts, w, h);
}

const swapSide = (s: string, from: RegExp, to: (m: string) => string) => s.replace(from, to);

/** Mirror zones left↔right: x → 1 − x, "(L)"↔"(R)", id suffix -l↔-r. */
export function mirrorZones(zones: readonly DiagramZone[]): DiagramZone[] {
  return zones.map((z) => ({
    id: swapSide(z.id, /-(l|r)$/, (m) => (m === '-l' ? '-r' : '-l')),
    label: swapSide(z.label, /\((L|R)\)/g, (m) => (m === '(L)' ? '(R)' : '(L)')),
    polygon: z.polygon.map(([x, y]) => [r4(1 - x), y] as const),
  }));
}
