// SUV / MPV: tall two-box profile, long flat roof with rails, tailgate,
// up to 3 seat rows.
import type { DiagramDef, DiagramZone } from './types';
import { boxZone, line, poly, rrect, zone, type Pt } from './geometry';
import { buildSide, SIDE_H, SIDE_W } from './sideView';
import { buildFront, buildRear } from './endView';
import { benchSeat, buildInterior, buildTop, frontPair } from './planView';

const z = (id: string, label: string, pts: readonly Pt[]): DiagramZone => zone(id, label, pts, SIDE_W, SIDE_H);
const bz = (id: string, label: string, x0: number, y0: number, x1: number, y1: number): DiagramZone =>
  boxZone(id, label, x0, y0, x1, y1, SIDE_W, SIDE_H);

const side = buildSide({
  contour: 'M 20 146 L 18 120 C 18 108 24 102 36 100 L 122 90 L 158 52 Q 162 45 172 45 L 340 44 Q 356 44 360 52 L 378 88 L 382 104 L 382 136 L 378 146',
  frontX: 20,
  rearX: 378,
  sillY: 146,
  wheelsX: [96, 300],
  wheelR: 27,
  archR: 32,
  glass: [
    'M 138 90 L 164 56 L 222 54 L 222 90 Z',
    'M 230 54 L 290 54 L 290 90 L 230 90 Z',
    'M 298 54 L 344 54 Q 352 54 356 62 L 368 90 L 298 90 Z',
  ],
  details: [
    line(176, 40, 338, 39), line(180, 40, 180, 45), line(334, 39, 334, 44),
    line(134, 92, 132, 144), line(226, 90, 226, 144), 'M 294 90 L 294 116 Q 292 130 278 138',
    line(186, 100, 202, 100), line(254, 100, 270, 100),
    'M 22 110 Q 24 103 34 103 L 64 99 L 60 111 Z',
    poly([[378, 92], [364, 92], [366, 116], [382, 116]], false),
    line(18, 128, 62, 128), line(382, 128, 342, 128),
    'M 134 102 L 128 92 Q 128 88 133 88 L 146 90 L 148 100 Z',
    rrect(316, 100, 12, 10, 2), line(126, 141, 268, 141),
  ],
  zones: [
    bz('front-bumper', 'Front bumper', 12, 96, 46, 150),
    bz('front-wing-l', 'Front wing (L)', 46, 92, 133, 146),
    z('bonnet', 'Bonnet', [[28, 98], [122, 86], [140, 90], [36, 108]]),
    z('windscreen', 'Windscreen', [[124, 90], [156, 50], [168, 54], [140, 92]]),
    bz('front-door-l', 'Front door (L)', 133, 90, 226, 146),
    bz('rear-door-l', 'Rear door (L)', 226, 90, 294, 146),
    bz('rear-quarter-l', 'Rear quarter (L)', 294, 88, 364, 146),
    z('tailgate', 'Tailgate', [[358, 50], [378, 88], [384, 120], [366, 120], [360, 90], [348, 54]]),
    bz('rear-bumper', 'Rear bumper', 362, 120, 388, 150),
    z('windows-l', 'Windows (L)', [[138, 90], [164, 54], [352, 54], [368, 90]]),
    z('roof', 'Roof', [[156, 36], [344, 34], [362, 50], [164, 54]]),
    bz('side-mirror-l', 'Side mirror (L)', 122, 84, 152, 104),
    bz('side-skirt-l', 'Side skirt (L)', 126, 136, 270, 152),
  ],
});

export const SUV_MPV: DiagramDef = {
  type: 'SUV_MPV',
  label: 'SUV / MPV',
  views: {
    LEFT: side.left,
    RIGHT: side.right,
    FRONT: buildFront({
      roofHalf: 62, roofY: 30, glassHalf: 74, beltY: 90, bodyHalf: 88, bodyBottom: 164, tyreW: 26,
      lamp: { top: 100, h: 16, w: 32 }, grille: { halfW: 36, top: 108, bottom: 132 }, plateY: 140, bumperY: 134,
    }),
    REAR: buildRear({
      roofHalf: 62, roofY: 30, glassHalf: 74, beltY: 90, bodyHalf: 88, bodyBottom: 164, tyreW: 26,
      glass: { topHalf: 56, bottomHalf: 66, top: 38, bottom: 86 },
      lamp: { top: 96, h: 28, w: 20 }, plateY: 116, bumperY: 138,
      lid: { id: 'tailgate', label: 'Tailgate' },
    }),
    TOP: buildTop({
      halfW: 76, nose: 14, tail: 386, noseR: 28, tailR: 16, wheelsY: [92, 296],
      wsTop: 116, wsBot: 152, roofHalf: 62, roofEnd: 336, rearGlassEnd: 358,
      rear: { id: 'tailgate', label: 'Tailgate' }, roofRails: true,
    }),
    INTERIOR: buildInterior({
      halfW: 76, nose: 14, tail: 386, noseR: 28, tailR: 16, wheelsY: [92, 296],
      dashY: 112, dashH: 22, wall: 8,
      seats: [
        ...frontPair(156, 54),
        benchSeat('second-row-seats', 'Second row seats', 230, 50),
        benchSeat('third-row-seats', 'Third row seats', 296, 44, 60),
      ],
      console: { top: 140, bottom: 212 },
      floors: [
        { id: 'floor-front', label: 'Floor/Carpet (front)', top: 134, bottom: 156 },
        { id: 'floor-rear', label: 'Floor/Carpet (rear)', top: 210, bottom: 230 },
        { id: 'floor-third', label: 'Floor/Carpet (third row)', top: 280, bottom: 296 },
      ],
      cargo: { id: 'cargo-area', label: 'Boot/Cargo area', top: 342, bottom: 374 },
    }),
  },
};
