// Car (sedan / hatchback): low three-box profile, 2 rows, boot.
import type { DiagramDef, DiagramZone } from './types';
import { boxZone, circle, line, poly, rrect, zone, type Pt } from './geometry';
import { buildSide, SIDE_H, SIDE_W } from './sideView';
import { buildFront, buildRear } from './endView';
import { benchSeat, buildInterior, buildTop, frontPair } from './planView';

const z = (id: string, label: string, pts: readonly Pt[]): DiagramZone => zone(id, label, pts, SIDE_W, SIDE_H);
const bz = (id: string, label: string, x0: number, y0: number, x1: number, y1: number): DiagramZone =>
  boxZone(id, label, x0, y0, x1, y1, SIDE_W, SIDE_H);

const WINDOW: Pt[] = [[150, 98], [180, 71], [222, 61], [262, 66], [308, 98]];

const side = buildSide({
  contour: 'M 20 150 L 18 132 C 18 120 24 114 36 112 L 132 100 L 172 66 Q 222 50 270 60 L 322 94 L 372 98 C 380 99 383 108 382 118 L 382 140 L 378 150',
  frontX: 20,
  rearX: 378,
  sillY: 150,
  wheelsX: [92, 304],
  wheelR: 24,
  archR: 29,
  glass: ['M 150 98 L 180 71 Q 222 59 262 66 L 308 98 Z'],
  details: [
    line(226, 63, 228, 98), line(233, 63, 235, 98),
    line(138, 100, 136, 146), line(230, 98, 229, 148), 'M 306 98 L 300 120 Q 296 132 281 140',
    line(196, 110, 212, 110), line(266, 110, 280, 110),
    'M 22 124 C 22 118 28 115 36 115 L 66 111 L 62 123 Z',
    poly([[382, 104], [358, 102], [360, 116], [382, 116]], false),
    line(18, 136, 58, 136), line(382, 134, 344, 134),
    'M 146 100 L 140 90 Q 140 86 145 86 L 158 88 L 160 98 Z',
    rrect(330, 106, 12, 10, 2), line(120, 147, 276, 147),
  ],
  zones: [
    bz('front-bumper', 'Front bumper', 12, 108, 44, 154),
    bz('front-wing-l', 'Front wing (L)', 44, 102, 137, 150),
    z('bonnet', 'Bonnet', [[30, 106], [134, 94], [148, 100], [36, 120]]),
    z('windscreen', 'Windscreen', [[134, 96], [170, 60], [182, 68], [150, 100]]),
    bz('front-door-l', 'Front door (L)', 137, 98, 230, 150),
    bz('rear-door-l', 'Rear door (L)', 230, 98, 304, 150),
    bz('rear-quarter-l', 'Rear quarter (L)', 304, 96, 362, 150),
    z('boot', 'Boot lid', [[318, 90], [376, 94], [382, 106], [322, 102]]),
    bz('rear-bumper', 'Rear bumper', 362, 100, 388, 154),
    z('windows-l', 'Windows (L)', WINDOW),
    z('roof', 'Roof', [[172, 58], [222, 46], [272, 54], [264, 66], [222, 60], [180, 71]]),
    bz('side-mirror-l', 'Side mirror (L)', 134, 82, 164, 102),
    bz('side-skirt-l', 'Side skirt (L)', 122, 142, 274, 156),
  ],
});

export const CAR: DiagramDef = {
  type: 'CAR',
  label: 'Car (sedan / hatchback)',
  views: {
    LEFT: side.left,
    RIGHT: side.right,
    FRONT: buildFront({
      roofHalf: 52, roofY: 50, glassHalf: 70, beltY: 98, bodyHalf: 86, bodyBottom: 170, tyreW: 22,
      lamp: { top: 108, h: 16, w: 32 }, grille: { halfW: 32, top: 118, bottom: 138 }, plateY: 146, bumperY: 140,
    }),
    REAR: buildRear({
      roofHalf: 52, roofY: 50, glassHalf: 70, beltY: 98, bodyHalf: 86, bodyBottom: 170, tyreW: 22,
      glass: { topHalf: 48, bottomHalf: 64, top: 58, bottom: 92 },
      lamp: { top: 108, h: 16, w: 30 }, plateY: 122, bumperY: 142,
      lid: { id: 'boot', label: 'Boot lid' },
    }),
    TOP: buildTop({
      halfW: 72, nose: 16, tail: 384, noseR: 30, tailR: 24, wheelsY: [90, 302],
      wsTop: 130, wsBot: 168, roofHalf: 56, roofEnd: 266, rearGlassEnd: 318,
      rear: { id: 'boot', label: 'Boot' },
    }),
    INTERIOR: buildInterior({
      halfW: 72, nose: 16, tail: 384, noseR: 30, tailR: 24, wheelsY: [90, 302],
      dashY: 128, dashH: 22, wall: 8,
      seats: [...frontPair(178), benchSeat('rear-seat', 'Rear seat', 262)],
      console: { top: 160, bottom: 240 },
      floors: [
        { id: 'floor-front', label: 'Floor/Carpet (front)', top: 150, bottom: 178 },
        { id: 'floor-rear', label: 'Floor/Carpet (rear)', top: 236, bottom: 262 },
      ],
      cargo: { id: 'boot', label: 'Boot', top: 324, bottom: 368 },
      bulkheadY: 320,
      extra: [circle(100, 346, 3)],
    }),
  },
};
