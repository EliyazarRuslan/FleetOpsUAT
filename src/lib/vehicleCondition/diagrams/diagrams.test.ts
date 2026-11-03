import { describe, expect, it } from 'vitest';
import { DIAGRAM_TYPES, DIAGRAM_VIEWS } from '../types';
import { DIAGRAMS, FALLBACK_ZONES, diagramTypeFor, getDiagram, mirrorPathX, polygonArea, resolveZone } from './index';
import type { DiagramZone } from './types';

const ALLOWED = /^[MLCQAZ0-9.\-\s]+$/;

function centroid(z: DiagramZone): [number, number] {
  const n = z.polygon.length;
  return [z.polygon.reduce((a, p) => a + p[0], 0) / n, z.polygon.reduce((a, p) => a + p[1], 0) / n];
}

describe('diagram registry', () => {
  it('has every type and every view', () => {
    for (const type of DIAGRAM_TYPES) {
      expect(DIAGRAMS[type].type).toBe(type);
      for (const view of DIAGRAM_VIEWS) expect(DIAGRAMS[type].views[view].view).toBe(view);
    }
  });

  describe.each(DIAGRAM_TYPES.flatMap((t) => DIAGRAM_VIEWS.map((v) => [t, v] as const)))('%s %s', (type, view) => {
    const def = DIAGRAMS[type].views[view];

    it('has plain absolute path data', () => {
      expect(def.paths.length).toBeGreaterThanOrEqual(1);
      for (const p of def.paths) expect(p).toMatch(ALLOWED);
    });

    it('has enough zones with unique ids', () => {
      expect(def.zones.length).toBeGreaterThanOrEqual(type === 'GENERIC' ? 2 : 3);
      const ids = def.zones.map((z) => z.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('keeps polygons inside 0–1 and non-degenerate', () => {
      for (const z of def.zones) {
        expect(z.polygon.length).toBeGreaterThanOrEqual(3);
        for (const [x, y] of z.polygon) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(1);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(1);
        }
        expect(polygonArea(z.polygon)).toBeGreaterThan(0.0005);
        expect(z.label.trim()).not.toBe('');
      }
    });
  });

  it('getDiagram returns the registry entry', () => {
    expect(getDiagram('VAN')).toBe(DIAGRAMS.VAN);
  });
});

describe('resolveZone', () => {
  const zoneOf = (type: keyof typeof DIAGRAMS, view: 'LEFT' | 'RIGHT' | 'FRONT' | 'INTERIOR', id: string) => {
    const z = DIAGRAMS[type].views[view].zones.find((x) => x.id === id);
    if (!z) throw new Error(`missing ${id}`);
    return z;
  };

  it('hits the front door at its centre', () => {
    const [x, y] = centroid(zoneOf('CAR', 'LEFT', 'front-door-l'));
    expect(resolveZone('CAR', 'LEFT', x, y).label).toBe('Front door (L)');
  });

  it('prefers the smaller zone (wheel over wing)', () => {
    const [x, y] = centroid(zoneOf('CAR', 'LEFT', 'front-wheel-l'));
    expect(resolveZone('CAR', 'LEFT', x, y).id).toBe('front-wheel-l');
  });

  it('mirrors left zones onto the right view', () => {
    const [x, y] = centroid(zoneOf('SUV_MPV', 'LEFT', 'front-door-l'));
    expect(resolveZone('SUV_MPV', 'RIGHT', 1 - x, y).label).toBe('Front door (R)');
  });

  it('puts the steering wheel on the right (RHD)', () => {
    const [x] = centroid(zoneOf('CAR', 'INTERIOR', 'steering-wheel'));
    expect(x).toBeGreaterThan(0.5);
    const [dx, dy] = centroid(zoneOf('VAN', 'INTERIOR', 'driver-seat'));
    expect(resolveZone('VAN', 'INTERIOR', dx, dy).label).toBe('Driver seat');
  });

  it('shows the vehicle left headlamp on the image right in FRONT', () => {
    const [x] = centroid(zoneOf('TRUCK_PICKUP', 'FRONT', 'headlamp-l'));
    expect(x).toBeGreaterThan(0.5);
  });

  it('falls back outside every zone and on bad input', () => {
    expect(resolveZone('CAR', 'LEFT', 0.01, 0.01)).toEqual(FALLBACK_ZONES.LEFT);
    expect(resolveZone('VAN', 'TOP', 0.01, 0.99).label).toBe('Top');
    expect(resolveZone('CAR', 'FRONT', Number.NaN, 0.5).label).toBe('Front');
  });
});

describe('mirrorPathX', () => {
  it('flips x and arc sweep, keeps y', () => {
    expect(mirrorPathX('M 10 20 L 30 40 A 5 5 0 0 1 50 60 Z', 100)).toBe('M 90 20 L 70 40 A 5 5 0 0 0 50 60 Z');
    expect(mirrorPathX('M 0 0 C 10 1 20 2 30 3 Q 40 4 50 5', 200)).toBe('M 200 0 C 190 1 180 2 170 3 Q 160 4 150 5');
  });

  it('handles implicit repeated params', () => {
    expect(mirrorPathX('M 1 1 L 2 2 3 3', 10)).toBe('M 9 1 L 8 2 7 3');
  });

  it('round-trips every drawn path', () => {
    for (const type of DIAGRAM_TYPES) {
      for (const p of DIAGRAMS[type].views.LEFT.paths) {
        expect(mirrorPathX(mirrorPathX(p, 400), 400)).toBe(p.replace(/\s+/g, ' ').trim());
      }
    }
  });

  it('rejects relative or unsupported commands', () => {
    expect(() => mirrorPathX('m 1 1 l 2 2', 10)).toThrow();
    expect(() => mirrorPathX('M 1 1 H 5', 10)).toThrow();
  });
});

describe('diagramTypeFor', () => {
  it.each([
    ['SEDAN', undefined, 'CAR'],
    ['HATCH BACK', undefined, 'CAR'],
    ['hatchback', undefined, 'CAR'],
    ['SUV', undefined, 'SUV_MPV'],
    ['mpv', undefined, 'SUV_MPV'],
    ['VAN', undefined, 'VAN'],
    ['ELECT VAN', undefined, 'VAN'],
    ['elect van', 'PASSENGER', 'VAN'],
    ['TRUCK', undefined, 'TRUCK_PICKUP'],
    ['PICKUP', undefined, 'TRUCK_PICKUP'],
    ['Pick-up', undefined, 'TRUCK_PICKUP'],
    ['BUS', 'COMMERCIAL', 'GENERIC'],
    ['MOTORCYCLE', undefined, 'GENERIC'],
    ['OTHERS', undefined, 'GENERIC'],
    ['#N/A', undefined, 'GENERIC'],
    ['#N/A', 'COMMERCIAL', 'VAN'],
    [null, 'PASSENGER', 'CAR'],
    [undefined, undefined, 'GENERIC'],
    ['  ', 'COMMERCIAL', 'VAN'],
    ['JACKSONTAYJK', 'PASSENGER', 'CAR'],
    ['FORKLIFT', undefined, 'GENERIC'],
  ] as const)('%s (%s) → %s', (raw, cls, expected) => {
    expect(diagramTypeFor(raw, cls)).toBe(expected);
  });
});
