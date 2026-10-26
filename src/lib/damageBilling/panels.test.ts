import { describe, expect, it } from 'vitest';
import { DIAGRAMS, FALLBACK_ZONES } from '@/lib/vehicleCondition/diagrams';
import { DIAGRAM_TYPES, DIAGRAM_VIEWS, type DiagramType } from '@/lib/vehicleCondition/types';
import { bodyPanelsFor, classifyZoneId, isBodyPanel, labelsForPanel, panelForLabel, panelLabel } from './panels';

const everyZone = () =>
  DIAGRAM_TYPES.flatMap((type) =>
    DIAGRAM_VIEWS.flatMap((view) => DIAGRAMS[type].views[view].zones.map((z) => ({ type, view, zone: z }))),
  );

describe('panel map coverage', () => {
  it('every zone of every diagram type has an explicit classification', () => {
    const unclassified = everyZone().filter(({ view, zone }) => classifyZoneId(view, zone.id) === null);
    expect(unclassified.map(({ type, view, zone }) => `${type}/${view}/${zone.id}`)).toEqual([]);
  });
  it('every fallback zone is classified', () => {
    for (const view of DIAGRAM_VIEWS) expect(classifyZoneId(view, FALLBACK_ZONES[view].id)).not.toBeNull();
  });
  it('every zone label resolves to the same kind as its id', () => {
    for (const { type, view, zone } of everyZone()) {
      const r = panelForLabel(type, zone.label, view);
      expect(r.kind, `${type}/${view}/${zone.label}`).toBe(classifyZoneId(view, zone.id)?.kind);
      expect(r.zoneId).toBe(zone.id);
      if (r.kind === 'BODY_PANEL') expect(r.panelId).toBe(zone.id);
      else expect(r.panelId).toBeUndefined();
    }
  });
  it('all interior zones are NON_PANEL', () => {
    for (const { type, view, zone } of everyZone().filter((e) => e.view === 'INTERIOR')) {
      expect(panelForLabel(type, zone.label, view)).toMatchObject({ kind: 'NON_PANEL', group: 'INTERIOR' });
    }
  });
});

describe('panelForLabel', () => {
  it.each<[DiagramType, string, string, string, string]>([
    ['CAR', 'LEFT', 'Front door (L)', 'front-door-l', 'Front door (L)'],
    ['CAR', 'RIGHT', 'Front door (R)', 'front-door-r', 'Front door (R)'],
    ['CAR', 'FRONT', 'Bonnet', 'bonnet', 'Bonnet'],
    ['CAR', 'TOP', 'Boot', 'boot', 'Boot lid'],
    ['CAR', 'REAR', 'Boot lid', 'boot', 'Boot lid'],
    ['SUV_MPV', 'REAR', 'Tailgate', 'tailgate', 'Tailgate'],
    ['VAN', 'LEFT', 'Sliding door (L)', 'sliding-door-l', 'Sliding door (L)'],
    ['VAN', 'RIGHT', 'Cargo panel (R)', 'cargo-panel-r', 'Cargo panel (R)'],
    ['VAN', 'LEFT', 'Cab door (L)', 'front-door-l', 'Cab door (L)'],
    ['VAN', 'TOP', 'Rear doors', 'rear-doors', 'Rear doors'],
    ['TRUCK_PICKUP', 'LEFT', 'Cargo bed side (L)', 'bed-side-l', 'Cargo bed side (L)'],
    ['TRUCK_PICKUP', 'TOP', 'Cargo bed', 'cargo-bed', 'Cargo bed'],
    ['GENERIC', 'FRONT', 'Front bumper', 'front-bumper', 'Front bumper'],
  ])('%s %s "%s" → body panel %s', (type, view, label, panelId, pLabel) => {
    expect(panelForLabel(type, label, view as never)).toMatchObject({ kind: 'BODY_PANEL', panelId, panelLabel: pLabel });
  });

  it.each<[DiagramType, string, string, string]>([
    ['CAR', 'FRONT', 'Windscreen', 'GLASS'],
    ['CAR', 'LEFT', 'Windows (L)', 'GLASS'],
    ['CAR', 'REAR', 'Rear windscreen', 'GLASS'],
    ['CAR', 'FRONT', 'Headlamp (R)', 'LAMP'],
    ['CAR', 'REAR', 'Tail lamp (L)', 'LAMP'],
    ['CAR', 'FRONT', 'Grille', 'GRILLE'],
    ['CAR', 'REAR', 'Number plate', 'PLATE'],
    ['CAR', 'TOP', 'Side mirror (L)', 'MIRROR'],
    ['CAR', 'LEFT', 'Front wheel (L)', 'WHEEL'],
    ['VAN', 'RIGHT', 'Rear wheel (R)', 'WHEEL'],
    ['CAR', 'INTERIOR', 'Boot', 'INTERIOR'],
    ['TRUCK_PICKUP', 'INTERIOR', 'Cargo bed', 'INTERIOR'],
    ['CAR', 'INTERIOR', 'Interior', 'INTERIOR'],
  ])('%s %s "%s" → non-panel %s', (type, view, label, group) => {
    expect(panelForLabel(type, label, view as never)).toMatchObject({ kind: 'NON_PANEL', group });
  });

  it.each<[DiagramType, string, string]>([
    ['CAR', 'TOP', 'Left side'],
    ['SUV_MPV', 'TOP', 'Right side'],
    ['GENERIC', 'LEFT', 'Middle section (L)'],
    ['GENERIC', 'FRONT', 'Front panel & lamps'],
    ['GENERIC', 'TOP', 'Front / bonnet'],
    ['GENERIC', 'TOP', 'Rear'],
    ['CAR', 'LEFT', 'Left side'],
    ['CAR', 'TOP', 'Top'],
    ['CAR', 'REAR', 'Rear'],
  ])('%s %s "%s" → coarse', (type, view, label) => {
    expect(panelForLabel(type, label, view as never).kind).toBe('COARSE');
  });

  it('unknown label is coarse with no zone', () => {
    expect(panelForLabel('CAR', 'Flux capacitor', 'LEFT')).toEqual({ kind: 'COARSE', zoneId: null });
  });
  it('tolerates case and whitespace drift', () => {
    expect(panelForLabel('CAR', '  front DOOR (l) ', 'LEFT')).toMatchObject({ kind: 'BODY_PANEL', panelId: 'front-door-l' });
  });
  it('label from another view does not resolve (view matters)', () => {
    expect(panelForLabel('CAR', 'Front door (L)', 'FRONT').kind).toBe('COARSE');
  });
});

describe('physical panel identity', () => {
  it('same panel across views is one id', () => {
    const views = ['FRONT', 'LEFT', 'RIGHT', 'TOP'] as const;
    const ids = new Set(views.map((v) => panelForLabel('CAR', 'Bonnet', v).panelId));
    expect([...ids]).toEqual(['bonnet']);
    expect(panelForLabel('CAR', 'Roof', 'REAR').panelId).toBe(panelForLabel('CAR', 'Roof', 'TOP').panelId);
  });
  it('mirrored L/R panels are distinct', () => {
    for (const type of DIAGRAM_TYPES) {
      for (const p of bodyPanelsFor(type).filter((x) => x.panelId.endsWith('-l'))) {
        const mirror = p.panelId.replace(/-l$/, '-r');
        expect(isBodyPanel(type, mirror), `${type} ${mirror}`).toBe(true);
        expect(mirror).not.toBe(p.panelId);
      }
    }
  });
  it('reverse lookup lists every view label of a panel', () => {
    expect(labelsForPanel('CAR', 'boot')).toEqual(
      expect.arrayContaining([{ view: 'LEFT', label: 'Boot lid' }, { view: 'TOP', label: 'Boot' }, { view: 'REAR', label: 'Boot lid' }]),
    );
    expect(labelsForPanel('CAR', 'boot').some((l) => l.view === 'INTERIOR')).toBe(false);
    expect(labelsForPanel('CAR', 'nope')).toEqual([]);
  });
  it('panelLabel and bodyPanelsFor', () => {
    expect(panelLabel('VAN', 'front-door-r')).toBe('Cab door (R)');
    expect(panelLabel('VAN', 'windscreen')).toBeNull();
    const car = bodyPanelsFor('CAR').map((p) => p.panelId);
    expect(car).toEqual(expect.arrayContaining(['bonnet', 'roof', 'front-bumper', 'rear-bumper', 'boot', 'front-wing-l', 'rear-quarter-r', 'side-skirt-l']));
    expect(car).not.toContain('windscreen');
    expect(new Set(car).size).toBe(car.length);
    expect(bodyPanelsFor('GENERIC').map((p) => p.panelId).sort()).toEqual(['front-bumper', 'rear-bumper', 'roof']);
  });
});
