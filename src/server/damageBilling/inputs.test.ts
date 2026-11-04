import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
import { callsMatching, resetDb } from './__fixtures__/fakeDb';
import { baselineRow, COND_IN, COND_OUT, condRow, markRow, scenario } from './__fixtures__/scenario';
import { DamageBillingError } from './errors';
import { checklistFrom, closeSectionOf, isMissingAnswer, loadAssessmentInputs, MISSING_ANSWERS, openSectionOf, RENTAL_VOUCHER_TYPES } from './inputs';

const load = async () => {
  const { dbModule } = await import('./__fixtures__/fakeDb');
  const p = await dbModule.getReadPool();
  return loadAssessmentInputs(() => p.request() as never, COND_IN);
};
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof DamageBillingError ? e.code : String(e)));

beforeEach(() => resetDb());

describe('registry-derived checklist rules', () => {
  it('first option is present, the others are missing', () => {
    expect(isMissingAnswer(['YES', 'NO'], 'NO')).toBe(true);
    expect(isMissingAnswer(['YES', 'MISSING'], 'missing')).toBe(true);
    expect(isMissingAnswer(['YES', 'NO'], 'YES')).toBe(false);
    expect(isMissingAnswer(['YES', 'NO'], '')).toBe(false);
    expect(isMissingAnswer(['YES', 'NO'], 'MAYBE')).toBe(false);
  });

  it('rental vouchers only; missing answers come from the Close leg fields', () => {
    expect(RENTAL_VOUCHER_TYPES).toEqual(expect.arrayContaining(['ccr-st-rental-passenger', 'ccr-lt-rental-commercial']));
    expect(MISSING_ANSWERS.floorMats).toEqual(['MISSING']);
    expect(MISSING_ANSWERS.remoteKeySet).toEqual(['NO']);
    expect(closeSectionOf('cce-checklist-van')).toBeNull();
  });

  it('checklist: missing items, voucher cleanliness fallback, warning lights', () => {
    const section = closeSectionOf('ccr-st-rental-passenger')!;
    const open = openSectionOf('ccr-st-rental-passenger');
    const out = checklistFrom(section, {
      'open.remoteKeySet': 'YES', 'open.floorMats': 'YES', 'open.spareTyre': 'YES',
      'close.remoteKeySet': 'NO', 'close.floorMats': 'MISSING', 'close.spareTyre': 'YES',
      'close.cleanliness': 'NO', 'close.warningLights': 'ON', 'open.digitalCard': 'NO',
    }, null, open);
    expect(out).toEqual({ cleanliness: 'DIRTY', missingItems: ['remoteKeySet', 'floorMats'], warningLights: true });
    expect(checklistFrom(section, { 'close.cleanliness': 'NO' }, 'CLEAN', open).cleanliness).toBe('CLEAN');
  });

  it('D3: a key / accessory is billed only when the Open leg had it AND the Close leg says missing', () => {
    const section = closeSectionOf('ccr-st-rental-passenger')!;
    const open = openSectionOf('ccr-st-rental-passenger');
    const out = checklistFrom(section, {
      'open.remoteKeySet': 'YES', 'close.remoteKeySet': 'NO', // had it, lost it → billed
      'open.spareTyre': 'NO', 'close.spareTyre': 'NO', // never had it → not billed
      'close.floorMats': 'MISSING', // Open unanswered → not billed
      'open.carJackTools': 'MAYBE', 'close.carJackTools': 'NO', // Open unknown → not billed
    }, null, open);
    expect(out.missingItems).toEqual(['remoteKeySet']);
    expect(checklistFrom(section, { 'open.remoteKeySet': 'YES', 'close.remoteKeySet': 'NO' }, null, null).missingItems).toEqual([]);
  });
});

describe('loadAssessmentInputs', () => {
  it('maps condition, NEW marks, compare, checklist, vehicle, customer and evidence', async () => {
    scenario({
      marks: [markRow('m1'), markRow('m2', { status: 'PRE_EXISTING', zone: 'Bonnet' }), markRow('m3', { view: 'FRONT', zone: null })],
      photos: [
        { id: 'p1', mark_id: 'm1', kind: 'MARK', angle: null, url: '/uploads/a.jpg', created_at: null },
        { id: 'p2', mark_id: 'm2', kind: 'MARK', angle: null, url: '/uploads/b.jpg', created_at: null },
        { id: 'p3', mark_id: null, kind: 'WALKAROUND', angle: 'FRONT', url: '/uploads/c.jpg', created_at: null },
        { id: 'p4', mark_id: null, kind: 'WALKAROUND', angle: 'REAR', url: 'https://evil/x.jpg', created_at: null },
      ],
      formData: { 'open.carJackTools': 'YES', 'close.carJackTools': 'NO', 'close.cleanliness': 'YES', 'close.spareTyre': 'NO' },
    });
    const out = await load();
    expect(out.marks.map((m) => [m.id, m.zoneLabel])).toEqual([['m1', 'Front door (L)'], ['m3', '']]);
    expect(out.compare).toEqual({ fuelShortfallEighths: 3, evDropPct: null, kmDriven: 500, energy: 'FUEL' });
    expect(out.checklist).toEqual({ cleanliness: 'CLEAN', missingItems: ['carJackTools'], warningLights: false });
    expect(out.vehicle).toMatchObject({ priceTable: 'ASIAN', make: 'TOYOTA', model: 'TOYOTA COROLLA ALTIS' });
    expect(out).toMatchObject({ agreementNo: 'AG-1', customerCode: 'C001', customerName: 'Acme Pte Ltd', voucherId: 42 });
    expect(out.photos.map((p) => p.id)).toEqual(['p1', 'p3']);
    expect(out.readings.out).toMatchObject({ odometerKm: 10_000, fuelEighths: 8 });
    // Plate join normalises the fleet column; every value is bound.
    expect(callsMatching(/fc_fleet_listing/)[0]).toMatchObject({ inputs: { plate: 'SGX1234A' } });
    expect(callsMatching(/fc_fleet_listing/)[0].sql).toContain("UPPER(REPLACE(fl.vehicle_no, ' ', ''))");
  });

  it('continental make → CONTINENTAL; vans always ASIAN', async () => {
    scenario({ model: 'MERCEDES-BENZ C180' });
    expect((await load()).vehicle.priceTable).toBe('CONTINENTAL');
    resetDb();
    scenario({ model: 'MERCEDES-BENZ SPRINTER', cond: condRow({ diagram_type: 'VAN' }) });
    expect((await load()).vehicle).toMatchObject({ priceTable: 'ASIAN', vanOrLorry: true });
  });

  it('falls back to the voucher for model and hirer name', async () => {
    scenario({ model: null, customer: null, formData: { 'close.makeModel': 'BMW 320i', 'open.hirer': 'Jane Tan' } });
    const out = await load();
    expect(out.vehicle).toMatchObject({ model: 'BMW 320i', priceTable: 'CONTINENTAL' });
    expect(out.customerName).toBe('Jane Tan');
  });

  it('no baseline → no fuel / km compare', async () => {
    scenario({ cond: condRow({ baseline_condition_id: null }), baseline: null });
    const out = await load();
    expect(out.compare).toMatchObject({ fuelShortfallEighths: null, kmDriven: null });
    expect(out.readings.out).toBeNull();
  });

  it('regression (pre-open Task 4.14): the close leg’s baseline is the open leg, never the open leg’s own pre-open baseline', async () => {
    const PREOPEN_COND = '44444444-4444-4444-8444-444444444444';
    scenario({ baseline: baselineRow({ baseline_condition_id: PREOPEN_COND }) });
    const out = await load();
    expect(out.baselineConditionId).toBe(COND_OUT);
    expect(out.readings.out).toMatchObject({ odometerKm: 10_000, fuelEighths: 8 });
    const condIds = callsMatching(/FROM fc_vehicle_conditions c WHERE c\.id = @id/).map((c) => c.inputs.id);
    expect(condIds).not.toContain(PREOPEN_COND);
    expect(callsMatching(/fc_preopen_/)).toHaveLength(0);
  });

  it('NOT_FOUND / NOT_ASSESSABLE', async () => {
    scenario({ cond: null });
    expect(await code(load())).toBe('NOT_FOUND');
    resetDb();
    scenario({ cond: condRow({ locked_at: null }) });
    expect(await code(load())).toBe('NOT_ASSESSABLE');
    resetDb();
    scenario({ cond: condRow({ role: 'CHECK_OUT' }) });
    expect(await code(load())).toBe('NOT_ASSESSABLE');
    resetDb();
    scenario({ voucherType: 'cce-checklist-van' });
    expect(await code(load())).toBe('NOT_ASSESSABLE');
  });
});
