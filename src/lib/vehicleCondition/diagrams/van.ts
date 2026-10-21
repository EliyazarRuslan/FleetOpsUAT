// Van (panel / commercial, incl. electric): short nose, tall box body,
// sliding side door, twin rear doors, cab seats + cargo area.
import type { DiagramDef, DiagramZone } from './types';
import { boxZone, line, poly, rrect, zone, type Pt } from './geometry';
import { buildSide, SIDE_H, SIDE_W } from './sideView';
import { buildFront, buildRear } from './endView';
import { buildInterior, buildTop } from './planView';

const z = (id: string, label: string, pts: readonly Pt[]): DiagramZone => zone(id, label, pts, SIDE_W, SIDE_H);
const bz = (id: string, label: string, x0: number, y0: number, x1: number, y1: number): DiagramZone =>
  boxZone(id, label, x0, y0, x1, y1, SIDE_W, SIDE_H);

const side = buildSide({
  contour: 'M 18 148 L 16 120 C 16 110 20 104 30 102 L 62 96 L 100 38 Q 106 30 120 30 L 372 28 Q 382 28 382 38 L 384 140 L 380 148',
  frontX: 18,
  rearX: 380,
  sillY: 148,
  wheelsX: [74, 318],
  wheelR: 24,
  archR: 29,
  glass: ['M 106 92 L 122 46 Q 125 40 132 40 L 156 40 L 156 92 Z'],
  details: [
    line(102, 96, 104, 146), line(160, 34, 160, 146),
    line(168, 34, 168, 146), line(252, 34, 252, 146), line(252, 100, 372, 100),
    line(372, 30, 372, 146),
    line(132, 106, 146, 106), line(178, 106, 192, 106),
    'M 18 114 Q 20 106 28 106 L 54 102 L 52 114 Z',
    poly([[384, 108], [376, 108], [376, 134], [384, 134]], false),
    line(16, 132, 50, 132), line(384, 138, 348, 138),
    'M 104 90 L 92 78 Q 90 72 96 72 L 106 72 L 110 88 Z',
    rrect(64, 112, 12, 10, 2), line(104, 142, 290, 142),
  ],
  zones: [
    bz('front-bumper', 'Front bumper', 10, 100, 46, 152),
    bz('front-wing-l', 'Front wing (L)', 46, 96, 103, 148),
    z('windscreen', 'Windscreen', [[60, 94], [98, 34], [112, 40], [76, 98]]),
    bz('front-door-l', 'Cab door (L)', 103, 40, 162, 148),
    bz('sliding-door-l', 'Sliding door (L)', 162, 32, 252, 148),
    bz('cargo-panel-l', 'Cargo panel (L)', 252, 30, 330, 148),
    bz('rear-quarter-l', 'Rear quarter (L)', 330, 30, 386, 138),
    bz('rear-bumper', 'Rear bumper', 344, 134, 388, 152),
    z('windows-l', 'Cab window (L)', [[106, 92], [122, 42], [156, 40], [156, 92]]),
    z('roof', 'Roof', [[100, 30], [120, 22], [384, 20], [384, 34], [120, 36]]),
    bz('side-mirror-l', 'Side mirror (L)', 86, 68, 114, 94),
    bz('side-skirt-l', 'Side skirt (L)', 100, 138, 290, 154),
  ],
});

export const VAN: DiagramDef = {
  type: 'VAN',
  label: 'Van',
  views: {
    LEFT: side.left,
    RIGHT: side.right,
    FRONT: buildFront({
      roofHalf: 76, roofY: 14, glassHalf: 82, beltY: 96, bodyHalf: 88, bodyBottom: 168, tyreW: 22,
      lamp: { top: 104, h: 18, w: 28 }, grille: { halfW: 34, top: 110, bottom: 132 }, plateY: 142, bumperY: 136,
    }),
    REAR: buildRear({
      roofHalf: 76, roofY: 14, glassHalf: 82, beltY: 96, bodyHalf: 88, bodyBottom: 168, tyreW: 22,
      glass: { topHalf: 62, bottomHalf: 64, top: 28, bottom: 70 },
      lamp: { top: 84, h: 50, w: 10 }, plateY: 130, bumperY: 150,
      lid: { id: 'rear-doors', label: 'Rear doors', split: true },
    }),
    TOP: buildTop({
      halfW: 76, nose: 12, tail: 388, noseR: 26, tailR: 8, wheelsY: [68, 312],
      wsTop: 58, wsBot: 96, roofHalf: 70, roofEnd: 372, rearGlassEnd: 372,
      rear: { id: 'rear-doors', label: 'Rear doors' },
      extra: [line(34, 160, 166, 160), line(34, 220, 166, 220), line(34, 280, 166, 280)],
    }),
    INTERIOR: buildInterior({
      halfW: 76, nose: 12, tail: 388, noseR: 26, tailR: 8, wheelsY: [68, 312],
      dashY: 80, dashH: 22, wall: 7,
      seats: [
        { id: 'front-passenger-seat', label: 'Front passenger seat', x: 31, y: 126, w: 44, h: 54 },
        { id: 'middle-seat', label: 'Middle seat', x: 79, y: 126, w: 40, h: 54 },
        { id: 'driver-seat', label: 'Driver seat', x: 123, y: 126, w: 46, h: 54 },
      ],
      floors: [{ id: 'floor-front', label: 'Floor/Carpet (front)', top: 102, bottom: 126 }],
      cargo: { id: 'cargo-area', label: 'Cargo area', top: 196, bottom: 380 },
      bulkheadY: 188,
      extra: [rrect(30, 290, 16, 44, 4), rrect(154, 290, 16, 44, 4)],
    }),
  },
};
