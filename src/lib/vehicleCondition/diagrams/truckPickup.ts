// Truck / pickup: high-riding double cab with a separate open cargo bed.
import type { DiagramDef, DiagramZone } from './types';
import { boxZone, line, poly, rrect, zone, type Pt } from './geometry';
import { buildSide, SIDE_H, SIDE_W } from './sideView';
import { buildFront, buildRear } from './endView';
import { benchSeat, buildInterior, buildTop, frontPair } from './planView';

const z = (id: string, label: string, pts: readonly Pt[]): DiagramZone => zone(id, label, pts, SIDE_W, SIDE_H);
const bz = (id: string, label: string, x0: number, y0: number, x1: number, y1: number): DiagramZone =>
  boxZone(id, label, x0, y0, x1, y1, SIDE_W, SIDE_H);

const side = buildSide({
  contour: 'M 16 140 L 14 112 C 14 100 20 94 32 92 L 112 84 L 150 52 Q 154 46 164 46 L 236 45 Q 244 45 246 52 L 250 84 L 384 84 L 386 136 L 382 140',
  frontX: 16,
  rearX: 382,
  sillY: 140,
  wheelsX: [82, 306],
  wheelR: 28,
  archR: 33,
  glass: [
    'M 128 84 L 155 54 L 196 54 L 196 84 Z',
    'M 202 54 L 234 54 Q 239 54 239 60 L 242 84 L 202 84 Z',
  ],
  details: [
    line(124, 86, 122, 138), line(199, 84, 199, 138), line(250, 84, 250, 140),
    line(254, 90, 384, 90), line(372, 86, 372, 138),
    line(166, 94, 180, 94), line(218, 94, 232, 94),
    'M 16 102 Q 18 96 28 96 L 58 92 L 54 104 Z',
    poly([[386, 92], [378, 92], [378, 112], [386, 112]], false),
    line(14, 124, 54, 124), line(386, 130, 352, 130),
    'M 126 96 L 120 86 Q 120 82 125 82 L 138 84 L 140 94 Z',
    rrect(262, 100, 12, 10, 2), line(116, 135, 272, 135),
  ],
  zones: [
    bz('front-bumper', 'Front bumper', 8, 90, 44, 144),
    bz('front-wing-l', 'Front wing (L)', 44, 84, 123, 140),
    z('bonnet', 'Bonnet', [[24, 90], [112, 80], [128, 84], [30, 100]]),
    z('windscreen', 'Windscreen', [[114, 84], [148, 48], [160, 54], [128, 86]]),
    bz('front-door-l', 'Front door (L)', 123, 84, 199, 140),
    bz('rear-door-l', 'Rear door (L)', 199, 84, 250, 140),
    bz('bed-side-l', 'Cargo bed side (L)', 250, 82, 372, 140),
    bz('tailgate', 'Tailgate', 372, 82, 390, 128),
    bz('rear-bumper', 'Rear bumper', 350, 126, 390, 144),
    z('windows-l', 'Windows (L)', [[128, 84], [155, 52], [240, 52], [244, 84]]),
    z('roof', 'Roof', [[150, 40], [246, 40], [246, 54], [154, 54]]),
    bz('side-mirror-l', 'Side mirror (L)', 114, 78, 144, 98),
    bz('side-skirt-l', 'Side skirt (L)', 114, 130, 274, 146),
  ],
});

export const TRUCK_PICKUP: DiagramDef = {
  type: 'TRUCK_PICKUP',
  label: 'Truck / pickup',
  views: {
    LEFT: side.left,
    RIGHT: side.right,
    FRONT: buildFront({
      roofHalf: 58, roofY: 30, glassHalf: 70, beltY: 86, bodyHalf: 88, bodyBottom: 158, tyreW: 28,
      lamp: { top: 94, h: 16, w: 28 }, grille: { halfW: 46, top: 100, bottom: 130 }, plateY: 138, bumperY: 132,
    }),
    REAR: buildRear({
      roofHalf: 58, roofY: 30, glassHalf: 70, beltY: 84, bodyHalf: 88, bodyBottom: 158, tyreW: 28,
      glass: { topHalf: 44, bottomHalf: 50, top: 40, bottom: 70 },
      lamp: { top: 90, h: 30, w: 14 }, plateY: 136, bumperY: 130,
      lid: { id: 'tailgate', label: 'Tailgate' },
    }),
    TOP: buildTop({
      halfW: 76, nose: 12, tail: 388, noseR: 24, tailR: 8, wheelsY: [78, 302],
      wsTop: 108, wsBot: 146, roofHalf: 60, roofEnd: 236, rearGlassEnd: 246,
      rear: { id: 'cargo-bed', label: 'Cargo bed' }, bed: true,
    }),
    INTERIOR: buildInterior({
      halfW: 76, nose: 12, tail: 388, noseR: 24, tailR: 8, wheelsY: [78, 302],
      dashY: 100, dashH: 22, wall: 8,
      seats: [...frontPair(138, 52), benchSeat('rear-seat', 'Rear seat', 200, 40)],
      console: { top: 124, bottom: 192 },
      floors: [
        { id: 'floor-front', label: 'Floor/Carpet (front)', top: 122, bottom: 138 },
        { id: 'floor-rear', label: 'Floor/Carpet (rear)', top: 190, bottom: 200 },
      ],
      cargo: { id: 'cargo-bed', label: 'Cargo bed', top: 254, bottom: 374 },
      bulkheadY: 246,
      extra: [rrect(30, 280, 14, 44, 4), rrect(156, 280, 14, 44, 4)],
    }),
  },
};
