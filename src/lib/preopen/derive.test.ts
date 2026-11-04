import { describe, expect, it } from 'vitest';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import type { VoucherFormData } from '@/lib/vehicleVouchers/types';
import { deriveActions, type DeriveInput, type DeriveMark } from './derive';
import { ACTION_CATEGORIES, FIELD_REF_MAX, LABEL_MAX } from './types';

const NOW = new Date('2026-11-04T08:00:00Z');
const SETTINGS = { tyreMaxAgeYears: 5, treadReplaceMm: 3 };

/** Form-data key, asserted against the real template so fixtures cannot drift. */
function key(section: string, field: string): string {
  const s = PREOPEN_TEMPLATE.sections.find((x) => x.key === section);
  if (!s?.fields.some((f) => f.key === field)) throw new Error(`no field ${section}.${field}`);
  return voucherFieldValueKey(section, field);
}

const mark = (id: string, view: DeriveMark['view'], zone: string | null, damageType = 'SCRATCH', status = 'NEW'): DeriveMark =>
  ({ id, view, zone, damageType, status });

const input = (formData: VoucherFormData = {}, marks: readonly DeriveMark[] = []): DeriveInput =>
  ({ formData, diagramType: 'CAR', marks, now: NOW, settings: SETTINGS });

/** A fully answered, all-OK form. */
function allOkForm(): VoucherFormData {
  const okFor: Record<string, string> = { bodywork: 'NO', interior: 'OK', kit: 'PRESENT', electrical: 'OK' };
  const entries = PREOPEN_TEMPLATE.sections.flatMap((s) =>
    s.fields.flatMap((f): [string, string][] => {
      if (s.key === 'electrical' && f.kind === 'selectDetail') return [[key(s.key, f.key), f.options?.[0] ?? '']];
      if (f.kind === 'select' && s.key !== 'tyres') return [[key(s.key, f.key), okFor[s.key]]];
      return [];
    }),
  );
  const tyres = (['FL', 'FR', 'RL', 'RR', 'SP'] as const).flatMap((w): [string, string][] => [
    [key('tyres', `dot${w}`), '1024'],
    [key('tyres', `tread${w}`), '6'],
    [key('tyres', `sidewall${w}`), 'OK'],
  ]);
  return { ...Object.fromEntries([...entries, ...tyres]), [key('bodywork', 'vehicleNumber')]: 'SAB1234X' };
}

describe('deriveActions — empty', () => {
  it('gives no actions for an all-OK form with no marks', () => {
    expect(deriveActions(input(allOkForm()))).toEqual([]);
  });

  it('gives no actions for a blank form with no marks', () => {
    expect(deriveActions(input())).toEqual([]);
  });
});

describe('deriveActions — bodywork marks', () => {
  it('groups NEW marks on one panel into one action', () => {
    const out = deriveActions(input({}, [
      mark('a', 'LEFT', 'Front door (L)', 'SCRATCH'),
      mark('b', 'LEFT', 'front door (l)', 'DENT'),
    ]));
    expect(out).toEqual([{
      category: 'BODYWORK',
      fieldRef: 'mark:panel:front-door-l',
      label: 'Front door (L) — 2 marks (scratch, dent)',
      markIds: ['a', 'b'],
      sort: 0,
    }]);
  });

  it('groups the same panel across views (boot lid on TOP and REAR)', () => {
    const out = deriveActions(input({}, [mark('a', 'TOP', 'Boot'), mark('b', 'REAR', 'Boot lid', 'SCRATCH')]));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ fieldRef: 'mark:panel:boot', label: 'Boot lid — 2 marks (scratch)', markIds: ['a', 'b'] });
  });

  it('says "1 mark" for a single mark', () => {
    const [a] = deriveActions(input({}, [mark('a', 'FRONT', 'Bonnet', 'CHIP')]));
    expect(a.label).toBe('Bonnet — 1 mark (chip)');
  });

  it('puts coarse and unknown-zone marks on one mark:coarse action', () => {
    const out = deriveActions(input({}, [
      mark('a', 'LEFT', 'Left side'),
      mark('b', 'TOP', null, 'DENT'),
      mark('c', 'LEFT', 'Flux capacitor'),
    ]));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ category: 'BODYWORK', fieldRef: 'mark:coarse', markIds: ['a', 'b', 'c'] });
    expect(out[0].label).toMatch(/3 marks \(scratch, dent\)$/);
  });

  it('keys non-panel zones by view and zone id', () => {
    const out = deriveActions(input({}, [
      mark('a', 'FRONT', 'Windscreen', 'CRACK'),
      mark('b', 'INTERIOR', 'Boot', 'STAIN'),
      mark('c', 'FRONT', 'Windscreen', 'CHIP'),
    ]));
    expect(out.map((a) => [a.fieldRef, a.label, a.markIds])).toEqual([
      ['mark:zone:FRONT:windscreen', 'Windscreen — 2 marks (crack, chip)', ['a', 'c']],
      ['mark:zone:INTERIOR:boot', 'Boot — 1 mark (stain)', ['b']],
    ]);
    expect(out.every((a) => a.category === 'BODYWORK')).toBe(true);
  });

  it('ignores PRE_EXISTING and RESOLVED marks', () => {
    const out = deriveActions(input({}, [
      mark('a', 'FRONT', 'Bonnet', 'SCRATCH', 'PRE_EXISTING'),
      mark('b', 'FRONT', 'Bonnet', 'SCRATCH', 'RESOLVED'),
    ]));
    expect(out).toEqual([]);
  });

  it('orders panels, then non-panel zones, then coarse', () => {
    const out = deriveActions(input({}, [
      mark('c', 'TOP', 'Top'),
      mark('z', 'FRONT', 'Grille'),
      mark('p', 'FRONT', 'Bonnet'),
    ]));
    expect(out.map((a) => a.fieldRef)).toEqual(['mark:panel:bonnet', 'mark:zone:FRONT:grille', 'mark:coarse']);
  });
});

describe('deriveActions — form fields', () => {
  it('turns a bodywork YES into a BODYWORK field action', () => {
    const out = deriveActions(input({ ...allOkForm(), [key('bodywork', 'touchUp')]: 'YES' }));
    expect(out).toEqual([{ category: 'BODYWORK', fieldRef: 'field:bodywork.touchUp', label: 'Bodywork touch-up needed', markIds: [], sort: 0 }]);
  });

  it('turns each interior NEEDS_* answer into an INTERIOR action naming the answer', () => {
    const out = deriveActions(input({
      ...allOkForm(),
      [key('interior', 'seats')]: 'NEEDS_CLEANING',
      [key('interior', 'carpet')]: 'NEEDS_REFURB',
      [key('interior', 'odour')]: 'NEEDS_TREATMENT',
    }));
    expect(out.map((a) => [a.category, a.fieldRef, a.label])).toEqual([
      ['INTERIOR', 'field:interior.seats', 'Seats — needs cleaning'],
      ['INTERIOR', 'field:interior.carpet', 'Carpet — needs refurb'],
      ['INTERIOR', 'field:interior.odour', 'Odour / hygiene — needs treatment'],
    ]);
  });

  it('turns MISSING kit into KIT actions', () => {
    const out = deriveActions(input({ ...allOkForm(), [key('kit', 'jack')]: 'MISSING' }));
    expect(out).toEqual([{ category: 'KIT', fieldRef: 'field:kit.jack', label: 'Jack — missing', markIds: [], sort: 0 }]);
  });

  it('turns FAULT and warning lights ON into ELECTRICAL actions with the detail', () => {
    const out = deriveActions(input({
      ...allOkForm(),
      [key('electrical', 'headlamps')]: 'FAULT',
      [key('electrical', 'warningLights')]: 'ON',
      [`${key('electrical', 'warningLights')}.detail`]: '  ABS, engine ',
    }));
    expect(out.map((a) => [a.category, a.fieldRef, a.label])).toEqual([
      ['ELECTRICAL', 'field:electrical.headlamps', 'Headlamps — fault'],
      ['ELECTRICAL', 'field:electrical.warningLights', 'Dashboard warning lights — on: ABS, engine'],
    ]);
  });

  it('turns a leak or noise SEEN into OBSERVATION actions, detail optional', () => {
    const out = deriveActions(input({
      ...allOkForm(),
      [key('electrical', 'fluidLeak')]: 'SEEN',
      [`${key('electrical', 'fluidLeak')}.detail`]: 'under engine bay',
      [key('electrical', 'engineNoise')]: 'SEEN',
    }));
    expect(out.map((a) => [a.category, a.fieldRef, a.label])).toEqual([
      ['OBSERVATION', 'field:electrical.fluidLeak', 'Fluid leak — seen: under engine bay'],
      ['OBSERVATION', 'field:electrical.engineNoise', 'Unusual engine noise / idling — seen'],
    ]);
  });

  it('raises a TYRES action per tyre flag, using the settings passed in', () => {
    const out = deriveActions(input({
      ...allOkForm(),
      [key('tyres', 'dotFL')]: '0120',
      [key('tyres', 'treadFL')]: '1.2',
      [key('tyres', 'sidewallFL')]: 'DAMAGED',
      [key('tyres', 'treadSP')]: 2.5,
    }));
    expect(out.map((a) => [a.category, a.fieldRef])).toEqual([
      ['TYRES', 'tyre:FL:AGE'],
      ['TYRES', 'tyre:FL:LEGAL'],
      ['TYRES', 'tyre:FL:SIDEWALL'],
      ['TYRES', 'tyre:SP:REPLACE_SOON'],
    ]);
    expect(out[0].label).toContain('Front left');
    expect(out[0].label).toContain('0120');
    expect(out[3].label).toContain('Spare');
    const stricter = deriveActions({ ...input({ ...allOkForm(), [key('tyres', 'treadRR')]: '3.5' }), settings: { tyreMaxAgeYears: 5, treadReplaceMm: 4 } });
    expect(stricter.map((a) => a.fieldRef)).toEqual(['tyre:RR:REPLACE_SOON']);
  });

  it('turns each non-blank action item into an OTHER item:N action, trimmed to LABEL_MAX', () => {
    const long = `  ${'x'.repeat(LABEL_MAX + 50)}  `;
    const out = deriveActions(input({
      ...allOkForm(),
      [key('action-items', 'item1')]: '  Replace wiper blades ',
      [key('action-items', 'item2')]: '   ',
      [key('action-items', 'item4')]: long,
    }));
    expect(out.map((a) => [a.category, a.fieldRef])).toEqual([['OTHER', 'item:1'], ['OTHER', 'item:4']]);
    expect(out[0].label).toBe('Replace wiper blades');
    expect(out[1].label).toHaveLength(LABEL_MAX);
  });

  it('clips long details to LABEL_MAX', () => {
    const out = deriveActions(input({
      ...allOkForm(),
      [key('electrical', 'fluidLeak')]: 'SEEN',
      [`${key('electrical', 'fluidLeak')}.detail`]: 'y'.repeat(LABEL_MAX * 2),
    }));
    expect(out[0].label.length).toBeLessThanOrEqual(LABEL_MAX);
  });
});

describe('deriveActions — order, limits, determinism', () => {
  const busy = (): DeriveInput => input({
    ...allOkForm(),
    [key('action-items', 'item1')]: 'Top up washer fluid',
    [key('electrical', 'engineNoise')]: 'SEEN',
    [key('electrical', 'indicators')]: 'FAULT',
    [key('kit', 'warningTriangle')]: 'MISSING',
    [key('tyres', 'treadRL')]: '1.0',
    [key('interior', 'dashboard')]: 'NEEDS_CLEANING',
    [key('bodywork', 'panelAlignment')]: 'YES',
  }, [mark('m1', 'RIGHT', 'Front door (R)', 'DENT'), mark('m2', 'TOP', 'Top')]);

  it('sorts by category order with sequential sort numbers', () => {
    const out = deriveActions(busy());
    const rank = (c: string) => ACTION_CATEGORIES.indexOf(c as never);
    expect(out.map((a) => a.category)).toEqual([...out.map((a) => a.category)].sort((x, y) => rank(x) - rank(y)));
    expect(new Set(out.map((a) => a.category))).toEqual(new Set(ACTION_CATEGORIES));
    expect(out.map((a) => a.sort)).toEqual(out.map((_, i) => i));
    expect(out.slice(0, 3).map((a) => a.fieldRef)).toEqual(['mark:panel:front-door-r', 'mark:coarse', 'field:bodywork.panelAlignment']);
  });

  it('keeps every fieldRef unique and within FIELD_REF_MAX, every label within LABEL_MAX', () => {
    const out = deriveActions(busy());
    expect(new Set(out.map((a) => a.fieldRef)).size).toBe(out.length);
    for (const a of out) {
      expect(a.fieldRef.length).toBeLessThanOrEqual(FIELD_REF_MAX);
      expect(a.label.length).toBeGreaterThan(0);
      expect(a.label.length).toBeLessThanOrEqual(LABEL_MAX);
    }
  });

  it('is deterministic and does not mutate its input', () => {
    const a = busy();
    const snapshot = structuredClone({ formData: a.formData, marks: a.marks });
    expect(deriveActions(a)).toEqual(deriveActions(busy()));
    expect({ formData: a.formData, marks: a.marks }).toEqual(snapshot);
  });
});
