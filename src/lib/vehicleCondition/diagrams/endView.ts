// Front / rear elevation builder (200×200, centred). FRONT faces the nose so
// the vehicle's left is on the image right; REAR faces the tail so the
// vehicle's left is on the image left.
import type { DiagramViewDef, DiagramZone } from './types';
import { boxZone, line, poly, rrect, zone, type Pt } from './geometry';

export const END_W = 200;
export const END_H = 200;
const CX = 100;
const GROUND = 190;

export interface EndBody {
  roofHalf: number;
  roofY: number;
  /** Half-width of the glasshouse at the beltline. */
  glassHalf: number;
  beltY: number;
  bodyHalf: number;
  bodyBottom: number;
  tyreW: number;
}

export interface FrontSpec extends EndBody {
  lamp: { top: number; h: number; w: number };
  grille: { halfW: number; top: number; bottom: number };
  plateY: number;
  bumperY: number;
}

export interface RearSpec extends EndBody {
  /** Rear glass (cab window for a pickup): half-widths at top / bottom and y range. */
  glass: { topHalf: number; bottomHalf: number; top: number; bottom: number };
  lamp: { top: number; h: number; w: number };
  plateY: number;
  bumperY: number;
  /** What sits between the glass and the bumper. */
  lid: { id: string; label: string; split?: boolean };
}

const z = (id: string, label: string, pts: readonly Pt[]) => zone(id, label, pts, END_W, END_H);
const bz = (id: string, label: string, x0: number, y0: number, x1: number, y1: number) =>
  boxZone(id, label, x0, y0, x1, y1, END_W, END_H);

function silhouette(b: EndBody): string {
  const { roofHalf: rw, roofY: ry, glassHalf: gw, beltY: by, bodyHalf: sw, bodyBottom: bb } = b;
  const half: Pt[] = [[CX + rw - 8, ry], [CX + rw + 2, ry + 8], [CX + gw, by], [CX + sw, by + 8], [CX + sw, bb - 8], [CX + sw - 8, bb]];
  const mirror = (p: Pt): Pt => [2 * CX - p[0], p[1]];
  return poly([...half, ...[...half].reverse().map(mirror)]);
}

function tyres(b: EndBody): string[] {
  const h = GROUND - b.bodyBottom + 4;
  return [
    rrect(CX - b.bodyHalf + 6, b.bodyBottom - 4, b.tyreW, h, 4),
    rrect(CX + b.bodyHalf - 6 - b.tyreW, b.bodyBottom - 4, b.tyreW, h, 4),
  ];
}

function mirrors(b: EndBody): string[] {
  const m = (s: number): string => poly([
    [CX + s * b.glassHalf, b.beltY - 2], [CX + s * (b.bodyHalf + 7), b.beltY - 10],
    [CX + s * (b.bodyHalf + 8), b.beltY + 2], [CX + s * (b.glassHalf + 2), b.beltY + 4],
  ]);
  return [m(-1), m(1)];
}

function tyreZones(prefix: 'front' | 'rear', b: EndBody, leftOnImageRight: boolean): DiagramZone[] {
  const xL = CX - b.bodyHalf + 2;
  const xR = CX + b.bodyHalf - 10 - b.tyreW;
  const label = prefix === 'front' ? 'Front wheel' : 'Rear wheel';
  const [imgLeftSide, imgRightSide] = leftOnImageRight ? ['r', 'l'] : ['l', 'r'];
  return [
    bz(`${prefix}-wheel-${imgLeftSide}`, `${label} (${imgLeftSide.toUpperCase()})`, xL, b.bodyBottom - 6, xL + b.tyreW + 8, GROUND + 4),
    bz(`${prefix}-wheel-${imgRightSide}`, `${label} (${imgRightSide.toUpperCase()})`, xR, b.bodyBottom - 6, xR + b.tyreW + 8, GROUND + 4),
  ];
}

export function buildFront(s: FrontSpec): DiagramViewDef {
  const g = s.glassHalf;
  const glass: Pt[] = [[CX - s.roofHalf + 5, s.roofY + 6], [CX + s.roofHalf - 5, s.roofY + 6], [CX + g - 5, s.beltY - 3], [CX - g + 5, s.beltY - 3]];
  const lampOuter = s.bodyHalf - 5;
  const lamp = (side: number): Pt[] => [
    [CX + side * lampOuter, s.lamp.top], [CX + side * (lampOuter - s.lamp.w), s.lamp.top + 2],
    [CX + side * (lampOuter - s.lamp.w), s.lamp.top + s.lamp.h], [CX + side * lampOuter, s.lamp.top + s.lamp.h - 3],
  ];
  const gr = s.grille;
  const paths = [
    silhouette(s), poly(glass), poly(lamp(-1)), poly(lamp(1)),
    rrect(CX - gr.halfW, gr.top, gr.halfW * 2, gr.bottom - gr.top, 5),
    line(CX - gr.halfW + 6, (gr.top + gr.bottom) / 2, CX + gr.halfW - 6, (gr.top + gr.bottom) / 2),
    rrect(CX - 20, s.plateY, 40, 11, 2),
    line(CX - s.bodyHalf + 4, s.bumperY, CX + s.bodyHalf - 4, s.bumperY),
    line(CX - g + 2, s.beltY + 4, CX + g - 2, s.beltY + 4),
    ...mirrors(s), ...tyres(s),
  ];
  const zones: DiagramZone[] = [
    z('windscreen', 'Windscreen', glass),
    bz('roof', 'Roof', CX - s.roofHalf, s.roofY - 3, CX + s.roofHalf, s.roofY + 6),
    z('bonnet', 'Bonnet', [[CX - g, s.beltY - 2], [CX + g, s.beltY - 2], [CX + s.bodyHalf, s.lamp.top], [CX - s.bodyHalf, s.lamp.top]]),
    bz('headlamp-r', 'Headlamp (R)', CX - lampOuter - 3, s.lamp.top - 3, CX - lampOuter + s.lamp.w + 3, s.lamp.top + s.lamp.h + 3),
    bz('headlamp-l', 'Headlamp (L)', CX + lampOuter - s.lamp.w - 3, s.lamp.top - 3, CX + lampOuter + 3, s.lamp.top + s.lamp.h + 3),
    bz('grille', 'Grille', CX - gr.halfW, gr.top, CX + gr.halfW, gr.bottom),
    bz('number-plate', 'Number plate', CX - 22, s.plateY - 2, CX + 22, s.plateY + 13),
    bz('front-bumper', 'Front bumper', CX - s.bodyHalf, s.bumperY - 4, CX + s.bodyHalf, s.bodyBottom),
    bz('side-mirror-r', 'Side mirror (R)', CX - s.bodyHalf - 10, s.beltY - 13, CX - g, s.beltY + 6),
    bz('side-mirror-l', 'Side mirror (L)', CX + g, s.beltY - 13, CX + s.bodyHalf + 10, s.beltY + 6),
    ...tyreZones('front', s, true),
  ];
  return { view: 'FRONT', viewBox: { w: END_W, h: END_H }, paths, zones };
}

export function buildRear(s: RearSpec): DiagramViewDef {
  const gl = s.glass;
  const glass: Pt[] = [[CX - gl.topHalf, gl.top], [CX + gl.topHalf, gl.top], [CX + gl.bottomHalf, gl.bottom], [CX - gl.bottomHalf, gl.bottom]];
  const lampOuter = s.bodyHalf - 3;
  const lamp = (side: number): Pt[] => [
    [CX + side * lampOuter, s.lamp.top], [CX + side * (lampOuter - s.lamp.w), s.lamp.top],
    [CX + side * (lampOuter - s.lamp.w), s.lamp.top + s.lamp.h], [CX + side * lampOuter, s.lamp.top + s.lamp.h],
  ];
  const lidTop = Math.max(gl.bottom + 4, s.beltY + 2);
  const lidHalf = s.bodyHalf - s.lamp.w - 8;
  const paths = [
    silhouette(s), poly(glass), poly(lamp(-1)), poly(lamp(1)),
    rrect(CX - lidHalf, lidTop, lidHalf * 2, s.bumperY - lidTop - 4, 4),
    ...(s.lid.split ? [line(CX, gl.top - 4, CX, s.bumperY - 4)] : []),
    rrect(CX - 20, s.plateY, 40, 11, 2),
    line(CX - s.bodyHalf + 4, s.bumperY, CX + s.bodyHalf - 4, s.bumperY),
    ...tyres(s),
  ];
  const zones: DiagramZone[] = [
    z('rear-windscreen', gl.top > s.roofY + 20 ? 'Rear window' : 'Rear windscreen', glass),
    bz('roof', 'Roof', CX - s.roofHalf, s.roofY - 3, CX + s.roofHalf, s.roofY + 6),
    bz(s.lid.id, s.lid.label, CX - lidHalf, lidTop, CX + lidHalf, s.bumperY - 4),
    bz('tail-lamp-l', 'Tail lamp (L)', CX - lampOuter - 3, s.lamp.top - 3, CX - lampOuter + s.lamp.w + 3, s.lamp.top + s.lamp.h + 3),
    bz('tail-lamp-r', 'Tail lamp (R)', CX + lampOuter - s.lamp.w - 3, s.lamp.top - 3, CX + lampOuter + 3, s.lamp.top + s.lamp.h + 3),
    bz('number-plate', 'Number plate', CX - 22, s.plateY - 2, CX + 22, s.plateY + 13),
    bz('rear-bumper', 'Rear bumper', CX - s.bodyHalf, s.bumperY - 4, CX + s.bodyHalf, s.bodyBottom),
    ...tyreZones('rear', s, false),
  ];
  return { view: 'REAR', viewBox: { w: END_W, h: END_H }, paths, zones };
}
