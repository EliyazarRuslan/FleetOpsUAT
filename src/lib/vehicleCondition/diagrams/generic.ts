// Generic box vehicle for bus / motorcycle / others: neutral outline and
// coarse zones (marks there lean on photos for detail).
import type { DiagramDef, DiagramViewDef } from './types';
import { boxZone, line, rrect } from './geometry';
import { buildSide, SIDE_H, SIDE_W } from './sideView';
import { END_H, END_W } from './endView';
import { PLAN_H, PLAN_W, planOutline, seat } from './planView';

const sbz = (id: string, label: string, x0: number, x1: number) => boxZone(id, label, x0, 40, x1, 150, SIDE_W, SIDE_H);

const side = buildSide({
  contour: 'M 30 150 L 30 64 Q 30 46 48 46 L 352 46 Q 370 46 370 64 L 370 150',
  frontX: 30,
  rearX: 370,
  sillY: 150,
  wheelsX: [100, 300],
  wheelR: 24,
  archR: 29,
  glass: [rrect(52, 60, 296, 34, 6)],
  details: [line(30, 132, 370, 132), rrect(34, 108, 12, 14, 3), rrect(356, 108, 10, 14, 3), line(70, 94, 70, 132)],
  zones: [
    sbz('front-section-l', 'Front section (L)', 26, 140),
    sbz('middle-section-l', 'Middle section (L)', 140, 260),
    sbz('rear-section-l', 'Rear section (L)', 260, 374),
  ],
});

function end(view: 'FRONT' | 'REAR'): DiagramViewDef {
  const ebz = (id: string, label: string, y0: number, y1: number) => boxZone(id, label, 26, y0, 174, y1, END_W, END_H);
  const front = view === 'FRONT';
  return {
    view,
    viewBox: { w: END_W, h: END_H },
    paths: [
      rrect(30, 30, 140, 140, 14), rrect(44, 44, 112, 54, 8), line(30, 140, 170, 140),
      rrect(38, 112, 22, 12, 3), rrect(140, 112, 22, 12, 3),
      rrect(36, 166, 24, 22, 4), rrect(140, 166, 24, 22, 4),
    ],
    zones: [
      ebz(front ? 'windscreen' : 'rear-windscreen', front ? 'Windscreen' : 'Rear window', 40, 100),
      ebz(front ? 'front-panel' : 'rear-panel', front ? 'Front panel & lamps' : 'Rear panel & lamps', 100, 138),
      ebz(front ? 'front-bumper' : 'rear-bumper', front ? 'Front bumper' : 'Rear bumper', 138, 172),
    ],
  };
}

const body = { halfW: 72, nose: 20, tail: 380, noseR: 20, tailR: 20, wheelsY: [90, 310] as const };
const pbz = (id: string, label: string, y0: number, y1: number) => boxZone(id, label, 26, y0, 174, y1, PLAN_W, PLAN_H);

const TOP: DiagramViewDef = {
  view: 'TOP',
  viewBox: { w: PLAN_W, h: PLAN_H },
  paths: [planOutline(body), rrect(44, 60, 112, 290, 10), line(44, 110, 156, 110)],
  zones: [pbz('front-top', 'Front / bonnet', 14, 110), pbz('roof', 'Roof', 110, 352), pbz('rear-top', 'Rear', 352, 386)],
};

const INTERIOR: DiagramViewDef = {
  view: 'INTERIOR',
  viewBox: { w: PLAN_W, h: PLAN_H },
  paths: [
    planOutline(body), rrect(36, 40, 128, 330, 10),
    ...seat({ id: 'front-passenger-seat', label: 'Front passenger seat', x: 40, y: 80, w: 52, h: 56 }),
    ...seat({ id: 'driver-seat', label: 'Driver seat', x: 108, y: 80, w: 52, h: 56 }),
    line(36, 60, 164, 60),
  ],
  zones: [
    pbz('front-cabin', 'Front cabin & dashboard', 36, 150),
    pbz('rear-cabin', 'Rear cabin / load area', 150, 372),
  ],
};

export const GENERIC: DiagramDef = {
  type: 'GENERIC',
  label: 'Other vehicle',
  views: { LEFT: side.left, RIGHT: side.right, FRONT: end('FRONT'), REAR: end('REAR'), TOP, INTERIOR },
};
