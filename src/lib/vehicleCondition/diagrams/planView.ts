// Plan-view builders (200×400, front at the top, vehicle's left on the image
// left): TOP exterior and INTERIOR seat plan. Right-hand drive — the
// steering wheel sits in front of the driver seat on the image right.
import type { DiagramViewDef, DiagramZone } from './types';
import { boxZone, circle, line, poly, rrect, zone, type Pt } from './geometry';

export const PLAN_W = 200;
export const PLAN_H = 400;
const CX = 100;
const f = (n: number) => String(Math.round(n * 10) / 10);
const bz = (id: string, label: string, x0: number, y0: number, x1: number, y1: number) =>
  boxZone(id, label, x0, y0, x1, y1, PLAN_W, PLAN_H);

export interface PlanBody {
  halfW: number;
  nose: number;
  tail: number;
  /** Corner rounding at nose / tail. */
  noseR: number;
  tailR: number;
  wheelsY: readonly [number, number];
}

export function planOutline(b: PlanBody): string {
  const { halfW: w, nose: n, tail: t, noseR: nr, tailR: tr } = b;
  return [
    `M ${f(CX - w + nr)} ${f(n)}`, `Q ${f(CX)} ${f(n - 5)} ${f(CX + w - nr)} ${f(n)}`,
    `Q ${f(CX + w)} ${f(n)} ${f(CX + w)} ${f(n + nr)}`, `L ${f(CX + w)} ${f(t - tr)}`,
    `Q ${f(CX + w)} ${f(t)} ${f(CX + w - tr)} ${f(t)}`, `Q ${f(CX)} ${f(t + 3)} ${f(CX - w + tr)} ${f(t)}`,
    `Q ${f(CX - w)} ${f(t)} ${f(CX - w)} ${f(t - tr)}`, `L ${f(CX - w)} ${f(n + nr)}`,
    `Q ${f(CX - w)} ${f(n)} ${f(CX - w + nr)} ${f(n)}`, 'Z',
  ].join(' ');
}

function tyreStubs(b: PlanBody): string[] {
  return b.wheelsY.flatMap((y) => [rrect(CX - b.halfW - 4, y - 17, 6, 34, 2), rrect(CX + b.halfW - 2, y - 17, 6, 34, 2)]);
}

export interface TopSpec extends PlanBody {
  wsTop: number;
  wsBot: number;
  roofHalf: number;
  roofEnd: number;
  rearGlassEnd: number;
  rear: { id: string; label: string };
  /** Draw an open cargo bed (pickup) between rearGlassEnd and the tail. */
  bed?: boolean;
  roofRails?: boolean;
  /** Type-specific detail strokes. */
  extra?: readonly string[];
}

export function buildTop(s: TopSpec): DiagramViewDef {
  const rw = s.roofHalf;
  const wsTopHalf = Math.min(rw + 10, s.halfW - 6);
  const ws: Pt[] = [[CX - wsTopHalf, s.wsTop], [CX + wsTopHalf, s.wsTop], [CX + rw, s.wsBot], [CX - rw, s.wsBot]];
  const rg: Pt[] = [[CX - rw, s.roofEnd], [CX + rw, s.roofEnd], [CX + rw - 6, s.rearGlassEnd], [CX - rw + 6, s.rearGlassEnd]];
  const mirror = (side: number): string => poly([
    [CX + side * (s.halfW - 2), s.wsBot - 8], [CX + side * (s.halfW + 13), s.wsBot - 2],
    [CX + side * (s.halfW + 12), s.wsBot + 5], [CX + side * (s.halfW - 2), s.wsBot + 4],
  ]);
  const bedTop = s.rearGlassEnd + 8;
  const hasRearGlass = s.rearGlassEnd > s.roofEnd;
  const paths = [
    planOutline(s), poly(ws), rrect(CX - rw, s.wsBot, rw * 2, s.roofEnd - s.wsBot, 6), ...(hasRearGlass ? [poly(rg)] : []),
    `M ${f(CX - s.halfW + 8)} ${f(s.nose + 14)} Q ${f(CX)} ${f(s.nose + 8)} ${f(CX + s.halfW - 8)} ${f(s.nose + 14)}`,
    `M ${f(CX - s.halfW + 8)} ${f(s.tail - 12)} Q ${f(CX)} ${f(s.tail - 8)} ${f(CX + s.halfW - 8)} ${f(s.tail - 12)}`,
    mirror(-1), mirror(1), ...tyreStubs(s),
    ...(s.bed ? [rrect(CX - s.halfW + 7, bedTop, (s.halfW - 7) * 2, s.tail - 16 - bedTop, 4), line(CX - s.halfW, s.rearGlassEnd + 3, CX + s.halfW, s.rearGlassEnd + 3)] : []),
    ...(s.roofRails ? [line(CX - rw + 4, s.wsBot + 6, CX - rw + 4, s.roofEnd - 6), line(CX + rw - 4, s.wsBot + 6, CX + rw - 4, s.roofEnd - 6)] : []),
    ...(s.extra ?? []),
  ];
  const zones: DiagramZone[] = [
    bz('front-bumper', 'Front bumper', CX - s.halfW, s.nose - 6, CX + s.halfW, s.nose + 14),
    bz('bonnet', 'Bonnet', CX - s.halfW + 6, s.nose + 14, CX + s.halfW - 6, s.wsTop),
    zone('windscreen', 'Windscreen', ws, PLAN_W, PLAN_H),
    bz('roof', 'Roof', CX - rw, s.wsBot, CX + rw, s.roofEnd),
    ...(hasRearGlass ? [zone('rear-windscreen', s.bed ? 'Cab rear window' : 'Rear windscreen', rg, PLAN_W, PLAN_H)] : []),
    bz(s.rear.id, s.rear.label, CX - s.halfW + 6, s.rearGlassEnd, CX + s.halfW - 6, s.tail - 12),
    bz('rear-bumper', 'Rear bumper', CX - s.halfW, s.tail - 12, CX + s.halfW, s.tail + 6),
    bz('side-l', 'Left side', CX - s.halfW - 6, s.nose + 20, CX - rw, s.tail - 16),
    bz('side-r', 'Right side', CX + rw, s.nose + 20, CX + s.halfW + 6, s.tail - 16),
    bz('side-mirror-l', 'Side mirror (L)', CX - s.halfW - 16, s.wsBot - 11, CX - s.halfW + 2, s.wsBot + 8),
    bz('side-mirror-r', 'Side mirror (R)', CX + s.halfW - 2, s.wsBot - 11, CX + s.halfW + 16, s.wsBot + 8),
  ];
  return { view: 'TOP', viewBox: { w: PLAN_W, h: PLAN_H }, paths, zones };
}

export interface SeatDef {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Headrests across the seat (1 for a single seat, 2–3 for a bench). */
  headrests?: number;
}

export function seat(s: SeatDef): string[] {
  const n = s.headrests ?? 1;
  const cushionH = s.h * 0.6;
  const parts = [rrect(s.x, s.y, s.w, cushionH, 6), rrect(s.x - 1, s.y + cushionH - 2, s.w + 2, s.h - cushionH + 2, 5)];
  const slot = s.w / n;
  for (let k = 0; k < n; k++) parts.push(rrect(s.x + slot * k + slot * 0.25, s.y + s.h - 7, slot * 0.5, 5, 2));
  for (let k = 1; k < n; k++) parts.push(line(s.x + slot * k, s.y + 4, s.x + slot * k, s.y + s.h - 2));
  return parts;
}

/** Two front seats 54 wide either side of a console. */
export function frontPair(y: number, h = 58): SeatDef[] {
  return [
    { id: 'front-passenger-seat', label: 'Front passenger seat', x: CX - 66, y, w: 54, h },
    { id: 'driver-seat', label: 'Driver seat', x: CX + 12, y, w: 54, h },
  ];
}

export function benchSeat(id: string, label: string, y: number, h = 56, halfW = 66, headrests = 3): SeatDef {
  return { id, label, x: CX - halfW, y, w: halfW * 2, h, headrests };
}

export interface InteriorSpec extends PlanBody {
  dashY: number;
  dashH: number;
  /** Inner cabin wall inset from the body side. */
  wall: number;
  seats: readonly SeatDef[];
  console?: { top: number; bottom: number };
  floors: readonly { id: string; label: string; top: number; bottom: number }[];
  cargo: { id: string; label: string; top: number; bottom: number };
  /** y of a bulkhead / cab rear wall drawn across the body. */
  bulkheadY?: number;
  extra?: readonly string[];
}

function dashboard(s: InteriorSpec): string[] {
  const x0 = CX - s.halfW + s.wall;
  const x1 = CX + s.halfW - s.wall;
  const dash = `M ${f(x0)} ${f(s.dashY)} Q ${f(CX)} ${f(s.dashY - 10)} ${f(x1)} ${f(s.dashY)} L ${f(x1)} ${f(s.dashY + s.dashH)} Q ${f(CX)} ${f(s.dashY + s.dashH - 6)} ${f(x0)} ${f(s.dashY + s.dashH)} Z`;
  const driver = s.seats.find((x) => x.id === 'driver-seat');
  const sx = driver ? driver.x + driver.w / 2 : CX + 39;
  const sy = s.dashY + s.dashH + 4;
  return [dash, circle(sx, sy, 15), circle(sx, sy, 5), line(sx - 15, sy, sx - 5, sy), line(sx + 5, sy, sx + 15, sy), line(sx, sy + 5, sx, sy + 15)];
}

export function buildInterior(s: InteriorSpec): DiagramViewDef {
  const x0 = CX - s.halfW + s.wall;
  const x1 = CX + s.halfW - s.wall;
  const cabinTop = s.dashY - 16;
  const lastSeat = Math.max(...s.seats.map((x) => x.y + x.h));
  const cabinBottom = s.bulkheadY ?? s.cargo.bottom;
  const domeY = cabinTop + 4;
  const paths = [
    planOutline(s), rrect(x0, cabinTop, x1 - x0, cabinBottom - cabinTop, 10),
    ...dashboard(s), rrect(CX - 9, domeY, 18, 8, 3),
    ...s.seats.flatMap(seat),
    ...(s.console ? [rrect(CX - 8, s.console.top, 16, s.console.bottom - s.console.top, 4)] : []),
    ...(s.bulkheadY !== undefined ? [rrect(x0, s.bulkheadY + 6, x1 - x0, s.cargo.bottom - s.bulkheadY - 6, 6)] : []),
    ...tyreStubs(s), ...(s.extra ?? []),
  ];
  const seatZones = s.seats.map((x) => bz(x.id, x.label, x.x - 2, x.y - 2, x.x + x.w + 2, x.y + x.h + 2));
  const driver = s.seats.find((x) => x.id === 'driver-seat');
  const sx = driver ? driver.x + driver.w / 2 : CX + 39;
  const sy = s.dashY + s.dashH + 4;
  const zones: DiagramZone[] = [
    bz('dashboard', 'Dashboard', x0, s.dashY - 8, x1, s.dashY + s.dashH),
    bz('steering-wheel', 'Steering wheel', sx - 18, sy - 18, sx + 18, sy + 18),
    bz('roof-lining', 'Roof lining', CX - 13, domeY - 4, CX + 13, domeY + 12),
    ...seatZones,
    ...(s.console ? [bz('centre-console', 'Centre console', CX - 11, s.console.top, CX + 11, s.console.bottom)] : []),
    ...s.floors.map((fl) => bz(fl.id, fl.label, x0, fl.top, x1, fl.bottom)),
    bz(s.cargo.id, s.cargo.label, x0, s.cargo.top, x1, s.cargo.bottom),
    bz('door-trim-l', 'Door trim (L)', CX - s.halfW - 2, s.dashY + s.dashH, x0 + 3, lastSeat),
    bz('door-trim-r', 'Door trim (R)', x1 - 3, s.dashY + s.dashH, CX + s.halfW + 2, lastSeat),
  ];
  return { view: 'INTERIOR', viewBox: { w: PLAN_W, h: PLAN_H }, paths, zones };
}
