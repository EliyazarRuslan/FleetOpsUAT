import { describe, expect, it } from 'vitest';
import type { DamageType, DiagramView } from '@/lib/vehicleCondition/types';
import { DEFAULT_RATES } from './defaultRates';
import { priceAssessment, type EngineInput, type EngineLine, type EngineMark } from './engine';
import type { RateRow } from './engineTypes';

let seq = 0;
const mk = (zoneLabel: string, damageType: DamageType = 'SCRATCH', o: Partial<EngineMark> = {}): EngineMark => ({
  id: `m${++seq}`, view: 'LEFT', zoneLabel, damageType, severity: 'MINOR', ...o,
});
const at = (view: DiagramView, zoneLabel: string, damageType: DamageType = 'SCRATCH', o: Partial<EngineMark> = {}) =>
  mk(zoneLabel, damageType, { view, ...o });

const base = (o: Partial<EngineInput> = {}): EngineInput => ({
  marks: [],
  diagramType: 'CAR',
  compare: { fuelShortfallEighths: null, hasBaseline: true, evGivenPct: null, evReturnedPct: null, kmDriven: null, energy: 'FUEL' },
  checklist: { cleanliness: 'CLEAN', missingItems: [], warningLights: false },
  rates: DEFAULT_RATES,
  priceTable: 'ASIAN',
  mileageAllowanceKm: null,
  panelBeatingPanelIds: [],
  ...o,
});
const withRates = (patch: Record<string, number | null>): RateRow[] =>
  DEFAULT_RATES.map((r) => (r.code in patch ? { ...r, rate: patch[r.code] } : r));

const kinds = (lines: EngineLine[]) => lines.map((l) => l.kind);
const line = (lines: EngineLine[], kind: EngineLine['kind']) => lines.find((l) => l.kind === kind);

// LEFT-view body panels on a CAR, in a stable order.
const L = ['Front bumper', 'Front wing (L)', 'Bonnet', 'Front door (L)', 'Rear door (L)', 'Rear quarter (L)', 'Boot lid', 'Rear bumper', 'Roof', 'Side skirt (L)'];

describe('priceAssessment — bodywork package (price list examples)', () => {
  it('no marks, clean: no lines, zero totals', () => {
    const r = priceAssessment(base());
    expect(r).toEqual({ lines: [], subtotal: 0, gst: 0, total: 0, priceNeeded: false, coarseMarkIds: [] });
  });

  it('3 scratch panels Asian = $675', () => {
    const r = priceAssessment(base({ marks: L.slice(0, 3).map((p) => mk(p)) }));
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({ kind: 'SCRATCH', quantity: 3, unitRate: 225, amount: 675 });
    expect(r.lines[0].panelIds).toEqual(['front-bumper', 'front-wing-l', 'bonnet']);
    expect(r).toMatchObject({ subtotal: 675, gst: 60.75, total: 735.75, priceNeeded: false });
  });

  it('2 scratch + 2 dent Asian = 450 + 540 = $990', () => {
    const r = priceAssessment(base({ marks: [mk(L[0]), mk(L[1]), mk(L[2], 'DENT'), mk(L[3], 'DENT')] }));
    expect(kinds(r.lines)).toEqual(['SCRATCH', 'DENT']);
    expect(line(r.lines, 'SCRATCH')).toMatchObject({ quantity: 2, amount: 450 });
    expect(line(r.lines, 'DENT')).toMatchObject({ quantity: 2, unitRate: 270, amount: 540, panelIds: ['bonnet', 'front-door-l'] });
    expect(r.subtotal).toBe(990);
  });

  it('6 dent Asian = 1620 > 1470 → whole car dent $1,470', () => {
    const marks = L.slice(0, 6).map((p) => mk(p, 'DENT'));
    const r = priceAssessment(base({ marks }));
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({ kind: 'WHOLE_CAR', quantity: 1, unitRate: 1470, amount: 1470 });
    expect(r.lines[0].panelIds).toHaveLength(6);
    expect(r.lines[0].markIds).toEqual(marks.map((m) => m.id));
  });

  it('5 scratch Asian = 1125 < 1320 → stays a package', () => {
    const r = priceAssessment(base({ marks: L.slice(0, 5).map((p) => mk(p)) }));
    expect(r.lines[0]).toMatchObject({ kind: 'SCRATCH', amount: 1125 });
  });

  it('6 scratch Asian = 1350 > 1320 → whole car scratch', () => {
    const r = priceAssessment(base({ marks: L.slice(0, 6).map((p) => mk(p)) }));
    expect(r.lines[0]).toMatchObject({ kind: 'WHOLE_CAR', amount: 1320 });
  });

  it('7 scratch panels → whole car scratch', () => {
    const r = priceAssessment(base({ marks: L.slice(0, 7).map((p) => mk(p)) }));
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({ kind: 'WHOLE_CAR', unitRate: 1320, amount: 1320 });
  });

  it('>6 panels forces whole car even if the package were cheaper (rates edited)', () => {
    const rates = withRates({ BODY_SCRATCH_ASIAN: 10 });
    const r = priceAssessment(base({ rates, marks: L.slice(0, 7).map((p) => mk(p)) }));
    expect(r.lines[0]).toMatchObject({ kind: 'WHOLE_CAR', amount: 1320 });
  });

  it('mixed with any dent → whole car uses the dent price', () => {
    const marks = [...L.slice(0, 6).map((p) => mk(p)), mk(L[6], 'DENT')];
    expect(priceAssessment(base({ marks })).lines[0]).toMatchObject({ kind: 'WHOLE_CAR', amount: 1470 });
  });

  it('Continental 4 dents = $1,380', () => {
    const r = priceAssessment(base({ priceTable: 'CONTINENTAL', marks: L.slice(0, 4).map((p) => mk(p, 'DENT')) }));
    expect(r.lines).toEqual([expect.objectContaining({ kind: 'DENT', quantity: 4, unitRate: 345, amount: 1380 })]);
  });

  it('Continental 6 dents 2070 = whole car 2070 → keeps the package (tie)', () => {
    const r = priceAssessment(base({ priceTable: 'CONTINENTAL', marks: L.slice(0, 6).map((p) => mk(p, 'DENT')) }));
    expect(r.lines[0]).toMatchObject({ kind: 'DENT', amount: 2070 });
  });

  it('Continental 7 scratches → whole car scratch $1,845', () => {
    const r = priceAssessment(base({ priceTable: 'CONTINENTAL', marks: L.slice(0, 7).map((p) => mk(p)) }));
    expect(r.lines[0]).toMatchObject({ kind: 'WHOLE_CAR', amount: 1845 });
  });
});

describe('priceAssessment — panel identity and worst damage', () => {
  it('bonnet marked on FRONT and LEFT counts once', () => {
    const marks = [at('FRONT', 'Bonnet'), at('LEFT', 'Bonnet'), at('TOP', 'Bonnet')];
    const r = priceAssessment(base({ marks }));
    expect(r.lines[0]).toMatchObject({ kind: 'SCRATCH', quantity: 1, amount: 225, panelIds: ['bonnet'] });
    expect(r.lines[0].markIds).toEqual(marks.map((m) => m.id));
  });

  it('two marks on the same panel scratch + dent → dent only', () => {
    const r = priceAssessment(base({ marks: [mk('Front door (L)'), mk('Front door (L)', 'DENT')] }));
    expect(kinds(r.lines)).toEqual(['DENT']);
    expect(r.lines[0]).toMatchObject({ quantity: 1, amount: 270 });
    expect(r.lines[0].markIds).toHaveLength(2);
  });

  it('left and right doors are two panels', () => {
    const r = priceAssessment(base({ marks: [at('LEFT', 'Front door (L)'), at('RIGHT', 'Front door (R)')] }));
    expect(r.lines[0]).toMatchObject({ quantity: 2, panelIds: ['front-door-l', 'front-door-r'] });
  });

  it('CHIP prices as scratch, CRACK on a body panel as dent (A3)', () => {
    const r = priceAssessment(base({ marks: [mk('Bonnet', 'CHIP'), mk('Roof', 'CRACK')] }));
    expect(line(r.lines, 'SCRATCH')).toMatchObject({ panelIds: ['bonnet'] });
    expect(line(r.lines, 'DENT')).toMatchObject({ panelIds: ['roof'] });
  });

  it('PRE_EXISTING and RESOLVED marks are ignored', () => {
    const marks = [mk('Bonnet', 'DENT', { status: 'PRE_EXISTING' }), mk('Roof', 'SCRATCH', { status: 'RESOLVED' }), mk('Boot lid', 'SCRATCH', { status: 'NEW' })];
    const r = priceAssessment(base({ marks }));
    expect(r.lines).toEqual([expect.objectContaining({ kind: 'SCRATCH', panelIds: ['boot'], markIds: [marks[2].id] })]);
  });
});

describe('priceAssessment — pre-open baseline carry (preopen Task 4.15)', () => {
  it('pre-open damage carried through the open leg (PRE_EXISTING on the close leg) is never billed; new damage still is', () => {
    const carried = [
      mk('Bonnet', 'DENT', { status: 'PRE_EXISTING', severity: 'MAJOR' }),
      mk('Front door (L)', 'SCRATCH', { status: 'PRE_EXISTING' }),
    ];
    const fresh = mk('Rear door (L)', 'SCRATCH', { status: 'NEW' });
    expect(priceAssessment(base({ marks: carried }))).toMatchObject({ lines: [], total: 0 });
    const r = priceAssessment(base({ marks: [...carried, fresh] }));
    expect(r.lines).toEqual([expect.objectContaining({ kind: 'SCRATCH', quantity: 1, panelIds: ['rear-door-l'], markIds: [fresh.id] })]);
  });
});

describe('priceAssessment — coarse zones and overrides', () => {
  it('coarse mark is excluded until a panel override is set', () => {
    const coarse = at('TOP', 'Left side', 'DENT');
    const r = priceAssessment(base({ marks: [coarse, mk('Bonnet')] }));
    expect(r.coarseMarkIds).toEqual([coarse.id]);
    expect(kinds(r.lines)).toEqual(['SCRATCH']);
    expect(r.priceNeeded).toBe(false);

    const assigned = priceAssessment(base({ marks: [{ ...coarse, panelOverride: 'front-door-l' }, mk('Bonnet')] }));
    expect(assigned.coarseMarkIds).toEqual([]);
    expect(line(assigned.lines, 'DENT')).toMatchObject({ panelIds: ['front-door-l'], markIds: [coarse.id] });
  });

  it('generic sections and fallback zones are coarse', () => {
    const marks = [mk('Middle section (L)'), at('LEFT', 'Left side')];
    const r = priceAssessment(base({ diagramType: 'GENERIC', marks }));
    expect(r.coarseMarkIds).toEqual(marks.map((m) => m.id));
    expect(r.lines).toEqual([]);
  });

  it('an invalid override is ignored (mark stays coarse)', () => {
    const m = at('TOP', 'Right side', 'SCRATCH', { panelOverride: 'windscreen' });
    expect(priceAssessment(base({ marks: [m] })).coarseMarkIds).toEqual([m.id]);
  });

  it('override re-assigns a mark already on a panel', () => {
    const m = mk('Front door (L)', 'SCRATCH', { panelOverride: 'rear-door-l' });
    expect(priceAssessment(base({ marks: [m] })).lines[0].panelIds).toEqual(['rear-door-l']);
  });
});

describe('priceAssessment — non-panel and manual lines', () => {
  it('rims → WORKSHOP_QUOTE, one line per wheel across views', () => {
    const marks = [at('LEFT', 'Front wheel (L)'), at('FRONT', 'Front wheel (L)', 'DENT'), at('RIGHT', 'Rear wheel (R)')];
    const r = priceAssessment(base({ marks }));
    expect(kinds(r.lines)).toEqual(['WORKSHOP_QUOTE', 'WORKSHOP_QUOTE']);
    expect(r.lines[0]).toMatchObject({ amount: null, unitRate: null, markIds: [marks[0].id, marks[1].id] });
    expect(r.priceNeeded).toBe(true);
    expect(r.subtotal).toBe(0);
  });

  it('glass / lamp / mirror / interior → MANUAL price needed, deduped by zone', () => {
    const marks = [at('FRONT', 'Windscreen', 'CRACK'), at('LEFT', 'Windscreen', 'CHIP'), at('FRONT', 'Headlamp (L)', 'CRACK'), at('INTERIOR', 'Driver seat', 'STAIN')];
    const r = priceAssessment(base({ marks }));
    expect(kinds(r.lines)).toEqual(['MANUAL', 'MANUAL', 'MANUAL']);
    expect(r.lines[0]).toMatchObject({ label: 'Windscreen: crack, chip', markIds: [marks[0].id, marks[1].id], amount: null });
    expect(r.priceNeeded).toBe(true);
  });

  it('STAIN/TEAR/MISSING/OTHER on a body panel → MANUAL, not bodywork', () => {
    const marks = [mk('Bonnet', 'MISSING'), mk('Bonnet', 'OTHER'), mk('Roof', 'SCRATCH')];
    const r = priceAssessment(base({ marks }));
    expect(kinds(r.lines)).toEqual(['SCRATCH', 'MANUAL']);
    expect(line(r.lines, 'MANUAL')).toMatchObject({ label: 'Bonnet: missing, other', panelIds: ['bonnet'], amount: null });
    expect(line(r.lines, 'SCRATCH')).toMatchObject({ panelIds: ['roof'] });
  });

  it('interior "Boot" is not the boot lid', () => {
    const r = priceAssessment(base({ marks: [at('INTERIOR', 'Boot', 'TEAR')] }));
    expect(r.lines).toEqual([expect.objectContaining({ kind: 'MANUAL', panelIds: [] })]);
  });
});

describe('priceAssessment — panel beating', () => {
  const dents = [mk('Bonnet', 'DENT'), mk('Roof', 'DENT'), mk('Boot lid')];

  it('Asian: +$50 per toggled dent panel; toggles on non-dent panels ignored', () => {
    const r = priceAssessment(base({ marks: dents, panelBeatingPanelIds: ['bonnet', 'roof', 'boot', 'front-door-l'] }));
    expect(line(r.lines, 'PANEL_BEATING')).toMatchObject({ quantity: 2, unitRate: 50, amount: 100, panelIds: ['bonnet', 'roof'] });
    expect(r.subtotal).toBe(225 + 540 + 100);
  });

  it('Asian: panel beating stays a separate line under whole car', () => {
    const marks = L.slice(0, 7).map((p) => mk(p, 'DENT'));
    const r = priceAssessment(base({ marks, panelBeatingPanelIds: ['bonnet'] }));
    expect(kinds(r.lines)).toEqual(['WHOLE_CAR', 'PANEL_BEATING']);
    expect(r.subtotal).toBe(1470 + 50);
  });

  it('Continental: toggled panels → WORKSHOP_QUOTE, no rate', () => {
    const r = priceAssessment(base({ priceTable: 'CONTINENTAL', marks: dents, panelBeatingPanelIds: ['bonnet'] }));
    expect(line(r.lines, 'PANEL_BEATING')).toBeUndefined();
    expect(line(r.lines, 'WORKSHOP_QUOTE')).toMatchObject({ panelIds: ['bonnet'], amount: null });
    expect(r.priceNeeded).toBe(true);
  });

  it('no toggles → no panel beating line', () => {
    expect(kinds(priceAssessment(base({ marks: dents })).lines)).toEqual(['SCRATCH', 'DENT']);
  });
});

describe('priceAssessment — stickers', () => {
  it.each([[1, 50], [2, 50], [3, 100], [4, 100], [5, 200], [6, 200]])('%d panels → $%d', (n, amount) => {
    const r = priceAssessment(base({ stickerPanels: n }));
    expect(r.lines).toEqual([expect.objectContaining({ kind: 'STICKER', quantity: 1, unitRate: amount, amount })]);
  });
  it('more panels than any band → price needed', () => {
    expect(priceAssessment(base({ stickerPanels: 8 })).lines[0]).toMatchObject({ kind: 'STICKER', amount: null });
  });
  it('0 or undefined → no line', () => {
    expect(priceAssessment(base({ stickerPanels: 0 })).lines).toEqual([]);
  });
});

describe('priceAssessment — fuel, EV, mileage, checklist', () => {
  const cmp = (o: Partial<EngineInput['compare']>) => ({ ...base().compare, ...o });

  it('fuel 3/8 short with null rate → price needed + $25 surcharge priced', () => {
    const r = priceAssessment(base({ compare: cmp({ fuelShortfallEighths: 3 }) }));
    expect(kinds(r.lines)).toEqual(['FUEL', 'FUEL_SURCHARGE']);
    expect(line(r.lines, 'FUEL')).toMatchObject({ quantity: 3, unitRate: null, amount: null });
    expect(line(r.lines, 'FUEL_SURCHARGE')).toMatchObject({ quantity: 1, unitRate: 25, amount: 25 });
    expect(r).toMatchObject({ subtotal: 25, gst: 2.25, total: 27.25, priceNeeded: true });
  });

  it('fuel with a rate prices per eighth', () => {
    const r = priceAssessment(base({ rates: withRates({ FUEL_EIGHTH: 12.5 }), compare: cmp({ fuelShortfallEighths: 3 }) }));
    expect(line(r.lines, 'FUEL')).toMatchObject({ amount: 37.5 });
    expect(r.subtotal).toBe(62.5);
    expect(r.priceNeeded).toBe(false);
  });

  it.each([[0], [-2], [null]])('fuel shortfall %s → no fuel lines (overfill never credits)', (s) => {
    expect(priceAssessment(base({ compare: cmp({ fuelShortfallEighths: s }) })).lines).toEqual([]);
  });

  describe('EV low battery (target 80%, or the hand-out % when below 80)', () => {
    // Priced card: EV_PCT $0.50 per %, flat surcharge $25 (FUEL_SURCHARGE on the default card).
    // A check-out baseline exists in every case below unless the test says otherwise;
    // given null = that baseline's battery is unknown (or it was recorded as fuel).
    const rates = withRates({ EV_PCT: 0.5 });
    const ev = (given: number | null, returned: number | null) =>
      priceAssessment(base({ rates, compare: cmp({ energy: 'EV', hasBaseline: true, evGivenPct: given, evReturnedPct: returned }) }));
    const surchargeLines = (n: number) => [
      { kind: 'EV_CHARGE', label: `EV recharge (${n}% battery)`, markIds: [], panelIds: [], quantity: n, unitRate: 0.5, amount: n * 0.5 },
      { kind: 'FUEL_SURCHARGE', label: 'Recharging surcharge', markIds: [], panelIds: [], quantity: 1, unitRate: 25, amount: 25 },
    ];

    it('no check-out baseline at all → no EV lines, even when returned below 80 (never shown on the phone)', () => {
      const r = priceAssessment(base({ rates, compare: cmp({ energy: 'EV', hasBaseline: false, evGivenPct: null, evReturnedPct: 60 }) }));
      expect(r.lines).toEqual([]);
      expect(r.total).toBe(0);
    });

    it('baseline present, battery unknown / returned 60 → EV recharge × 20 + recharging surcharge', () => {
      expect(ev(null, 60).lines).toEqual(surchargeLines(20));
    });

    it('baseline recorded as FUEL (inputs map its battery to null) / EV returned 60 → EV recharge × 20 + surcharge', () => {
      expect(ev(null, 60).lines).toEqual(surchargeLines(20));
    });

    it.each([
      [95, 60, 20],
      [95, 79, 1],
      [70, 65, 5],
    ] as const)('given %s / returned %s → EV recharge × %s + recharging surcharge', (given, returned, n) => {
      const r = ev(given, returned);
      expect(r.lines).toEqual([
        { kind: 'EV_CHARGE', label: `EV recharge (${n}% battery)`, markIds: [], panelIds: [], quantity: n, unitRate: 0.5, amount: n * 0.5 },
        { kind: 'FUEL_SURCHARGE', label: 'Recharging surcharge', markIds: [], panelIds: [], quantity: 1, unitRate: 25, amount: 25 },
      ]);
      expect(r.subtotal).toBe(n * 0.5 + 25);
      expect(r.priceNeeded).toBe(false);
    });

    it('given 95 / returned 60 on the priced card: $10 + $25 = $35, GST $3.15, total $38.15', () => {
      expect(ev(95, 60)).toMatchObject({ subtotal: 35, gst: 3.15, total: 38.15 });
    });

    it.each([
      [95, 85],
      [95, 80],
      [70, 70],
      [null, 80],
      [95, null],
      [null, null],
    ] as const)('given %s / returned %s → no EV lines', (given, returned) => {
      expect(ev(given, returned).lines).toEqual([]);
    });

    it('EV rate missing → recharge needs a price, surcharge still priced', () => {
      const r = priceAssessment(base({ compare: cmp({ energy: 'EV', evGivenPct: 95, evReturnedPct: 60 }) }));
      expect(r.lines).toEqual([
        expect.objectContaining({ kind: 'EV_CHARGE', quantity: 20, unitRate: null, amount: null }),
        expect.objectContaining({ kind: 'FUEL_SURCHARGE', label: 'Recharging surcharge', amount: 25 }),
      ]);
      expect(r).toMatchObject({ subtotal: 25, priceNeeded: true });
    });

    it('fuel vehicle with a battery reading → no EV lines', () => {
      expect(priceAssessment(base({ rates, compare: cmp({ energy: 'FUEL', evGivenPct: 95, evReturnedPct: 10 }) })).lines).toEqual([]);
    });

    it.each([[Number.NaN], [-10], [120]])('returned reading %s → no EV lines, never a negative quantity', (returned) => {
      expect(ev(95, returned).lines).toEqual([]);
    });

    it('fuel shortfall is unchanged: refuelling surcharge label on fuel vehicles', () => {
      const r = priceAssessment(base({ rates: withRates({ FUEL_EIGHTH: 12.5 }), compare: cmp({ fuelShortfallEighths: 2 }) }));
      expect(r.lines).toEqual([
        { kind: 'FUEL', label: 'Fuel top-up (2/8 tank)', markIds: [], panelIds: [], quantity: 2, unitRate: 12.5, amount: 25 },
        { kind: 'FUEL_SURCHARGE', label: 'Refuelling surcharge', markIds: [], panelIds: [], quantity: 1, unitRate: 25, amount: 25 },
      ]);
    });
  });

  it('EV energy ignores a stray fuel shortfall', () => {
    expect(priceAssessment(base({ compare: cmp({ energy: 'EV', fuelShortfallEighths: 2 }) })).lines).toEqual([]);
  });

  it('mileage over allowance; none when allowance null or under', () => {
    const rates = withRates({ MILEAGE_KM: 0.3 });
    const over = priceAssessment(base({ rates, mileageAllowanceKm: 1000, compare: cmp({ kmDriven: 1250 }) }));
    expect(over.lines).toEqual([expect.objectContaining({ kind: 'MILEAGE', quantity: 250, unitRate: 0.3, amount: 75 })]);
    expect(priceAssessment(base({ rates, mileageAllowanceKm: null, compare: cmp({ kmDriven: 9999 }) })).lines).toEqual([]);
    expect(priceAssessment(base({ rates, mileageAllowanceKm: 1000, compare: cmp({ kmDriven: 900 }) })).lines).toEqual([]);
    expect(priceAssessment(base({ rates, mileageAllowanceKm: 1000, compare: cmp({ kmDriven: null }) })).lines).toEqual([]);
  });

  it('cleaning only when DIRTY', () => {
    const dirty = priceAssessment(base({ checklist: { cleanliness: 'DIRTY', missingItems: [], warningLights: false } }));
    expect(dirty.lines).toEqual([expect.objectContaining({ kind: 'CLEANING', amount: null })]);
    for (const c of ['CLEAN', 'ACCEPTABLE', null] as const) {
      expect(priceAssessment(base({ checklist: { cleanliness: c, missingItems: [], warningLights: false } })).lines).toEqual([]);
    }
  });

  it('one line per missing item (voucher key or rate code), deduped; unknown → MANUAL', () => {
    const r = priceAssessment(base({
      rates: withRates({ KEY_REMOTE_SET: 150 }),
      checklist: { cleanliness: null, missingItems: ['remoteKeySet', 'floorMats', 'ACC_FLOOR_MATS', 'umbrella'], warningLights: false },
    }));
    expect(kinds(r.lines)).toEqual(['KEYS', 'ACCESSORY', 'MANUAL']);
    expect(r.lines[0]).toMatchObject({ quantity: 1, amount: 150 });
    expect(r.lines[2]).toMatchObject({ label: 'Missing item: umbrella', amount: null });
  });

  it('warning lights line', () => {
    const r = priceAssessment(base({ checklist: { cleanliness: null, missingItems: [], warningLights: true } }));
    expect(r.lines).toEqual([expect.objectContaining({ kind: 'WARNING_LIGHTS', amount: null })]);
  });
});

describe('priceAssessment — rates, money and GST', () => {
  it('missing or inactive rate rows → price needed', () => {
    const rates = DEFAULT_RATES.map((r) => (r.code === 'BODY_SCRATCH_ASIAN' ? { ...r, active: false } : r));
    const r = priceAssessment(base({ rates, marks: [mk('Bonnet')] }));
    expect(r.lines[0]).toMatchObject({ kind: 'SCRATCH', unitRate: null, amount: null });
    expect(r.priceNeeded).toBe(true);
    expect(priceAssessment(base({ rates: [], marks: [mk('Bonnet')] })).lines[0].amount).toBeNull();
  });

  it('negative or non-finite rates are treated as missing', () => {
    const r = priceAssessment(base({ rates: withRates({ BODY_SCRATCH_ASIAN: -5 }), marks: [mk('Bonnet')] }));
    expect(r.lines[0].amount).toBeNull();
  });

  it('whole-car rate missing with >6 panels → WHOLE_CAR price needed', () => {
    const r = priceAssessment(base({ rates: withRates({ BODY_WHOLE_SCRATCH_ASIAN: null }), marks: L.slice(0, 7).map((p) => mk(p)) }));
    expect(r.lines[0]).toMatchObject({ kind: 'WHOLE_CAR', amount: null });
  });

  it('whole-car rate missing with ≤6 panels → package only', () => {
    const r = priceAssessment(base({ rates: withRates({ BODY_WHOLE_SCRATCH_ASIAN: null }), marks: L.slice(0, 6).map((p) => mk(p)) }));
    expect(r.lines[0]).toMatchObject({ kind: 'SCRATCH', amount: 1350 });
  });

  it('integer-cent arithmetic avoids float drift', () => {
    const r = priceAssessment(base({ rates: withRates({ FUEL_EIGHTH: 0.1, FUEL_SURCHARGE: 0.2 }), compare: { ...base().compare, fuelShortfallEighths: 1 } }));
    expect(r.subtotal).toBe(0.3);
  });

  it('GST rounds to cents on priced lines only; custom rate', () => {
    const r = priceAssessment(base({ marks: [mk('Bonnet')], compare: { ...base().compare, fuelShortfallEighths: 1 }, gstRate: 0.07 }));
    // 225 + 25 priced, fuel per-eighth unpriced
    expect(r).toMatchObject({ subtotal: 250, gst: 17.5, total: 267.5, priceNeeded: true });
    expect(priceAssessment(base({ rates: withRates({ BODY_SCRATCH_ASIAN: 0.05 }), marks: [mk('Bonnet')] })).gst).toBe(0);
    expect(priceAssessment(base({ rates: withRates({ BODY_SCRATCH_ASIAN: 0.06 }), marks: [mk('Bonnet')] })).gst).toBe(0.01);
  });

  it.each([[-0.1], [1.5], [Number.NaN]])('rejects gstRate %s', (g) => {
    expect(() => priceAssessment(base({ gstRate: g }))).toThrow(RangeError);
  });

  it('line order: bodywork, panel beating, quotes, manual, sticker, fuel, mileage, cleaning, items, lights', () => {
    const r = priceAssessment(base({
      marks: [mk('Bonnet', 'DENT'), mk('Front wheel (L)'), at('FRONT', 'Grille', 'CRACK')],
      panelBeatingPanelIds: ['bonnet'],
      stickerPanels: 1,
      compare: { fuelShortfallEighths: 1, hasBaseline: true, evGivenPct: null, evReturnedPct: null, kmDriven: 500, energy: 'FUEL' },
      mileageAllowanceKm: 100,
      checklist: { cleanliness: 'DIRTY', missingItems: ['spareTyre'], warningLights: true },
    }));
    expect(kinds(r.lines)).toEqual([
      'DENT', 'PANEL_BEATING', 'WORKSHOP_QUOTE', 'MANUAL', 'STICKER', 'FUEL', 'FUEL_SURCHARGE',
      'MILEAGE', 'CLEANING', 'ACCESSORY', 'WARNING_LIGHTS',
    ]);
  });

  it('does not mutate its input', () => {
    const input = base({ marks: [mk('Bonnet'), mk('Bonnet', 'DENT')], panelBeatingPanelIds: ['bonnet'] });
    const snapshot = JSON.stringify(input);
    priceAssessment(input);
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});
