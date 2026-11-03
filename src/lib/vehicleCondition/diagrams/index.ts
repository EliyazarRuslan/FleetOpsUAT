// Vehicle diagram registry: outlines + tap zones per diagram type and view.
import type { DiagramType, DiagramView } from '../types';
import { normalizeVehicleType, UNKNOWN_TYPE } from '@/lib/format/vehicleType';
import type { DiagramDef, DiagramZone } from './types';
import { CAR } from './car';
import { SUV_MPV } from './suvMpv';
import { VAN } from './van';
import { TRUCK_PICKUP } from './truckPickup';
import { GENERIC } from './generic';

export type { DiagramDef, DiagramViewDef, DiagramZone } from './types';
export { mirrorPathX } from './geometry';

export const DIAGRAMS: Record<DiagramType, DiagramDef> = { CAR, SUV_MPV, VAN, TRUCK_PICKUP, GENERIC };

export function getDiagram(type: DiagramType): DiagramDef {
  return DIAGRAMS[type] ?? GENERIC;
}

const WHOLE: DiagramZone['polygon'] = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** Zone returned when a point is on the view but outside every drawn zone. */
export const FALLBACK_ZONES: Record<DiagramView, DiagramZone> = {
  TOP: { id: 'top', label: 'Top', polygon: WHOLE },
  FRONT: { id: 'front', label: 'Front', polygon: WHOLE },
  REAR: { id: 'rear', label: 'Rear', polygon: WHOLE },
  LEFT: { id: 'left-side', label: 'Left side', polygon: WHOLE },
  RIGHT: { id: 'right-side', label: 'Right side', polygon: WHOLE },
  INTERIOR: { id: 'interior', label: 'Interior', polygon: WHOLE },
};

function contains(polygon: DiagramZone['polygon'], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function polygonArea(polygon: DiagramZone['polygon']): number {
  let sum = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    sum += polygon[j][0] * polygon[i][1] - polygon[i][0] * polygon[j][1];
  }
  return Math.abs(sum) / 2;
}

/** Zone under a normalised (0–1) point: smallest containing zone wins, else the view fallback. */
export function resolveZone(type: DiagramType, view: DiagramView, x: number, y: number): DiagramZone {
  const fallback = FALLBACK_ZONES[view];
  if (!Number.isFinite(x) || !Number.isFinite(y)) return fallback;
  const zones = getDiagram(type).views[view]?.zones ?? [];
  let best: DiagramZone | null = null;
  let bestArea = Infinity;
  for (const z of zones) {
    if (!contains(z.polygon, x, y)) continue;
    const area = polygonArea(z.polygon);
    if (area < bestArea) {
      best = z;
      bestArea = area;
    }
  }
  return best ?? fallback;
}

/** Ordered keyword rules over the normalised, upper-cased vehicle_type. */
const TYPE_RULES: readonly (readonly [RegExp, DiagramType])[] = [
  [/\b(BUS|MINIBUS|COACH|MOTOR\s*(CYCLE|BIKE)|SCOOTER|OTHERS?)\b/, 'GENERIC'],
  [/\b(TRUCK|PICK\s*-?\s*UP|LORRY|TIPPER)\b/, 'TRUCK_PICKUP'],
  [/\bVAN\b|\bMINIVAN\b/, 'VAN'],
  [/\b(SUV|MPV|CROSSOVER)\b/, 'SUV_MPV'],
  [/\b(SEDAN|SALOON|HATCH\s*-?\s*BACK|COUPE|CAR|ESTATE|WAGON)\b/, 'CAR'],
];

/**
 * Diagram type for a raw `fc_fleet_listing.vehicle_type`. Unknown or garbage
 * values fall back to the template's vehicle class (commercial → van,
 * passenger → car), else the generic outline.
 */
export function diagramTypeFor(
  rawVehicleType: string | null | undefined,
  vehicleClass?: 'COMMERCIAL' | 'PASSENGER',
): DiagramType {
  const label = normalizeVehicleType(rawVehicleType);
  if (label !== UNKNOWN_TYPE) {
    const key = label.toUpperCase();
    const hit = TYPE_RULES.find(([re]) => re.test(key));
    if (hit) return hit[1];
  }
  if (vehicleClass === 'COMMERCIAL') return 'VAN';
  if (vehicleClass === 'PASSENGER') return 'CAR';
  return 'GENERIC';
}
