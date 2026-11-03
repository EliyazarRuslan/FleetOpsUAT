// Side elevation builder (LEFT view, front to the image left, 400×200).
// A type supplies its top contour, glass and detail strokes; the builder
// closes the underside around the wheel arches, draws the wheels and adds
// wheel zones. RIGHT is derived by mirroring.
import type { DiagramViewDef, DiagramZone } from './types';
import { circle, circleZone, mirrorPathX, mirrorZones } from './geometry';

export const SIDE_W = 400;
export const SIDE_H = 200;
export const GROUND_Y = 184;

export interface SideSpec {
  /** Top contour: starts `M frontX sillY`, runs over the roof, ends at `rearX sillY` (no Z). */
  contour: string;
  frontX: number;
  rearX: number;
  sillY: number;
  /** Wheel centres, front first. */
  wheelsX: readonly number[];
  wheelR: number;
  archR: number;
  glass: readonly string[];
  details: readonly string[];
  /** Body zones for the LEFT view (wheel zones are added automatically). */
  zones: readonly DiagramZone[];
}

const f = (n: number) => String(Math.round(n * 10) / 10);

function underside(s: SideSpec, wheelY: number): string {
  const dy = wheelY - s.sillY;
  const half = Math.sqrt(Math.max(s.archR * s.archR - dy * dy, 1));
  const parts = [`L ${f(s.rearX)} ${f(s.sillY)}`];
  for (const wx of [...s.wheelsX].reverse()) {
    parts.push(`L ${f(wx + half)} ${f(s.sillY)}`);
    parts.push(`A ${f(s.archR)} ${f(s.archR)} 0 0 0 ${f(wx - half)} ${f(s.sillY)}`);
  }
  parts.push(`L ${f(s.frontX)} ${f(s.sillY)} Z`);
  return parts.join(' ');
}

function wheel(cx: number, cy: number, r: number): string[] {
  const spokes = Array.from({ length: 5 }, (_, k) => {
    const a = (Math.PI * 2 * k) / 5 - Math.PI / 2;
    const [ix, iy] = [cx + Math.cos(a) * r * 0.22, cy + Math.sin(a) * r * 0.22];
    const [ox, oy] = [cx + Math.cos(a) * r * 0.58, cy + Math.sin(a) * r * 0.58];
    return `M ${f(ix)} ${f(iy)} L ${f(ox)} ${f(oy)}`;
  }).join(' ');
  return [circle(cx, cy, r), circle(cx, cy, r * 0.62), circle(cx, cy, r * 0.18), spokes];
}

export function buildSide(s: SideSpec): { left: DiagramViewDef; right: DiagramViewDef } {
  const wheelY = GROUND_Y - s.wheelR;
  const outline = `${s.contour} ${underside(s, wheelY)}`;
  const wheels = s.wheelsX.flatMap((wx) => wheel(wx, wheelY, s.wheelR));
  const paths = [outline, ...s.glass, ...s.details, ...wheels];
  const names = ['front', 'rear'];
  const wheelZones = s.wheelsX.map((wx, k) => {
    const pos = names[Math.min(k, 1)];
    return circleZone(`${pos}-wheel-l`, `${pos === 'front' ? 'Front' : 'Rear'} wheel (L)`, wx, wheelY, s.wheelR + 3, SIDE_W, SIDE_H);
  });
  const zones = [...s.zones, ...wheelZones];
  const viewBox = { w: SIDE_W, h: SIDE_H };
  return {
    left: { view: 'LEFT', viewBox, paths, zones },
    right: {
      view: 'RIGHT',
      viewBox,
      paths: paths.map((p) => mirrorPathX(p, SIDE_W)),
      zones: mirrorZones(zones),
    },
  };
}
