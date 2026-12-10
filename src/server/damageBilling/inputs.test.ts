import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
import { callsMatching, resetDb } from './__fixtures__/fakeDb';
import { baselineRow, COND_IN, COND_OUT, condRow, markRow, scenario } from './__fixtures__/scenario';
import { DamageBillingError } from './errors';
import type { VoucherField, VoucherFormData, VoucherSection } from '@/lib/vehicleVouchers/types';
import {
  checklistFrom, closeSectionOf, headerValue, isMissingAnswer, isPresentAnswer, keyCountDropped, loadAssessmentInputs,
  MISSING_ANSWERS, openSectionOf, PRESENT_ANSWERS, RENTAL_VOUCHER_TYPES,
} from './inputs';

const load = async () => {
  const { dbModule } = await import('./__fixtures__/fakeDb');
  const p = await dbModule.getReadPool();
  return loadAssessmentInputs(() => p.request() as never, COND_IN);
};
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof DamageBillingError ? e.code : String(e)));

beforeEach(() => resetDb());

// The legs as damage billing sees them (the registry plus its billing-only fields, e.g. warningLights).
const OPEN: VoucherSection = openSectionOf('rental-lt-passenger')!;
const CLOSE: VoucherSection = closeSectionOf('rental-lt-passenger')!;
const closeField = (key: string): VoucherField => CLOSE.fields.find((f) => f.key === key)!;

describe('answer rules (flagged choices)', () => {
  it.each([
    ['spareTyre', 'No', true], ['spareTyre', 'no', true], ['spareTyre', ' No ', true], ['spareTyre', 'Yes', false],
    ['spareTyre', '', false], ['spareTyre', null, false],
    ['remoteKeySet', 'Missing', true], ['remoteKeySet', 'Qty 1', false], ['floorMats', 'Missing', true], ['floorMats', 'All', false],
  ])('isMissingAnswer(%s, %s) = %s', (key, value, want) => expect(isMissingAnswer(closeField(key), value)).toBe(want));

  it('isMissingAnswer without a field is false', () => expect(isMissingAnswer(undefined, 'No')).toBe(false));

  it.each([
    ['spareTyre', 'Yes', true], ['spareTyre', 'No', false], ['remoteKeySet', 'Qty 2', true],
    ['remoteKeySet', 'Missing', false], ['spareTyre', 'Maybe', false], ['spareTyre', undefined, false],
  ])('isPresentAnswer(%s, %s) = %s', (key, value, want) => expect(isPresentAnswer(closeField(key), value)).toBe(want));

  it.each([
    ['Qty 2', 'Qty 1', 1], ['Qty 1', 'Qty 1', 0], ['Qty 1', 'Qty 2', 0],
    ['Qty 2', 'Missing', 0], [undefined, 'Qty 1', 0], ['YES', 'NO', 0],
  ])('keyCountDropped(%s, %s) = %s', (o, c, want) => expect(keyCountDropped(o, c)).toBe(want));

  it('reads the header from details', () => {
    expect(headerValue({ 'details.hirer': ' Acme ', 'open.hirer': 'Old' }, 'hirer')).toBe('Acme');
    expect(headerValue({ 'open.hirer': 'Old' }, 'hirer')).toBeNull();
  });
});

describe('registry-derived checklist rules', () => {
  it('rental vouchers only; answer sets come from the registry flagged / options', () => {
    expect(RENTAL_VOUCHER_TYPES).toEqual(
      ['rental-st-passenger', 'rental-st-commercial', 'rental-lt-passenger', 'rental-lt-commercial', 'rental-st-open-passenger', 'rental-st-open-commercial', 'rental-st-close-passenger', 'rental-st-close-commercial', 'rental-lt-open-passenger', 'rental-lt-open-commercial', 'rental-lt-close-passenger', 'rental-lt-close-commercial'],
    );
    expect(MISSING_ANSWERS.spareTyre).toEqual(['No']);
    expect(MISSING_ANSWERS.floorMats).toEqual(['Missing']);
    expect(MISSING_ANSWERS.remoteKeySet).toEqual(['Missing']);
    expect(PRESENT_ANSWERS.spareTyre).toEqual(['Yes']);
    expect(PRESENT_ANSWERS.remoteKeySet).toEqual(['Qty 1', 'Qty 2']);
    expect(closeSectionOf('exchange-passenger')).toBeNull();
    expect(closeSectionOf('rental-lt-passenger')?.fields.some((f) => f.key === 'warningLights')).toBe(true);
    expect(openSectionOf('rental-lt-passenger')?.key).toBe('open');
    // A voucher saved on a removed form is not assessable.
    expect(closeSectionOf('cce-checklist-van')).toBeNull();
    expect(closeSectionOf('ccr-st-rental-passenger')).toBeNull();
  });

  const keys = (data: VoucherFormData, cleanliness: string | null = null) =>
    checklistFrom(CLOSE, data, cleanliness, OPEN).missingItems;

  it('checklist: missing items, voucher cleanliness fallback, warning lights', () => {
    const out = checklistFrom(CLOSE, {
      'open.remoteKeySet': 'Qty 1', 'open.floorMats': 'All', 'open.spareTyre': 'Yes',
      'close.remoteKeySet': 'Missing', 'close.floorMats': 'Missing', 'close.spareTyre': 'Yes',
      'close.cleanliness': 'No', 'close.warningLights': 'ON', 'open.digitalCard': 'No',
    }, null, OPEN);
    expect(out).toEqual({ cleanliness: 'DIRTY', missingItems: ['remoteKeySet', 'floorMats'], warningLights: true });
    expect(checklistFrom(CLOSE, { 'close.cleanliness': 'No' }, 'CLEAN', OPEN).cleanliness).toBe('CLEAN');
  });

  it('D3: a key / accessory is billed only when the Open leg had it AND the Close leg says missing', () => {
    expect(keys({
      'open.spareTyre': 'Yes', 'close.spareTyre': 'No', // had it, lost it -> billed
      'open.carJackTools': 'No', 'close.carJackTools': 'No', // never had it -> not billed
      'close.floorMats': 'Missing', // Open unanswered -> not billed
      'open.digitalCard': 'Maybe', 'close.digitalCard': 'No', // Open unknown -> not billed
    })).toEqual(['spareTyre']);
    expect(checklistFrom(CLOSE, { 'open.spareTyre': 'Yes', 'close.spareTyre': 'No' }, null, null).missingItems).toEqual([]);
  });

  it.each([
    ['Qty 2', 'Qty 1', ['remoteKeySet']],
    ['Qty 1', 'Qty 1', []],
    ['Qty 1', 'Qty 2', []],
    [null, 'Qty 1', []],
    [null, 'Missing', []],
    ['Qty 1', 'Missing', ['remoteKeySet']],
    ['Qty 2', 'Missing', ['remoteKeySet']], // one line, not two
  ])('remote key set: open %s -> close %s bills %j', (open, close, want) => {
    expect(keys({ 'open.remoteKeySet': open, 'close.remoteKeySet': close })).toEqual(want);
  });

  it('close cleanliness No is dirty; Yes is clean', () => {
    expect(checklistFrom(CLOSE, { 'close.cleanliness': 'No' }, null, OPEN).cleanliness).toBe('DIRTY');
    expect(checklistFrom(CLOSE, { 'close.cleanliness': 'Yes' }, null, OPEN).cleanliness).toBe('CLEAN');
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
      formData: { 'open.carJackTools': 'Yes', 'close.carJackTools': 'No', 'close.cleanliness': 'Yes', 'close.spareTyre': 'No' },
    });
    const out = await load();
    expect(out.marks.map((m) => [m.id, m.zoneLabel])).toEqual([['m1', 'Front door (L)'], ['m3', '']]);
    expect(out.compare).toEqual({ fuelShortfallEighths: 3, hasBaseline: true, evGivenPct: null, evReturnedPct: null, kmDriven: 500, energy: 'FUEL' });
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
    scenario({ model: null, customer: null, formData: { 'details.makeModel': 'BMW 320i', 'details.hirer': 'Jane Tan' } });
    const out = await load();
    expect(out.vehicle).toMatchObject({ model: 'BMW 320i', priceTable: 'CONTINENTAL' });
    expect(out.customerName).toBe('Jane Tan');
  });

  it('agreement number falls back to the details header', async () => {
    scenario({ cond: condRow({ agreement_no: null }), formData: { 'details.agreementNo': ' AG-9 ' } });
    expect((await load()).agreementNo).toBe('AG-9');
  });

  it('EV: hand-out and returned battery % come from EV readings only', async () => {
    const evIn = condRow({ energy: 'EV', fuel_eighths: null, battery_pct: 60 });
    scenario({ cond: evIn, baseline: baselineRow({ energy: 'EV', fuel_eighths: null, battery_pct: 95 }) });
    expect((await load()).compare).toMatchObject({ energy: 'EV', hasBaseline: true, evGivenPct: 95, evReturnedPct: 60, fuelShortfallEighths: null });
    resetDb();
    // Check-out recorded as fuel: the hand-out % is unknown, the returned % still counts.
    scenario({ cond: evIn });
    expect((await load()).compare).toMatchObject({ energy: 'EV', hasBaseline: true, evGivenPct: null, evReturnedPct: 60 });
    resetDb();
    // EV check-out with no battery reading: baseline present, hand-out % unknown.
    scenario({ cond: evIn, baseline: baselineRow({ energy: 'EV', fuel_eighths: null, battery_pct: null }) });
    expect((await load()).compare).toMatchObject({ hasBaseline: true, evGivenPct: null, evReturnedPct: 60 });
  });

  it('hasBaseline follows the presence of the check-out condition row', async () => {
    const evIn = condRow({ energy: 'EV', fuel_eighths: null, battery_pct: 60 });
    scenario({ cond: { ...evIn, baseline_condition_id: null }, baseline: null });
    expect((await load()).compare).toMatchObject({ hasBaseline: false, evGivenPct: null, evReturnedPct: 60 });
    resetDb();
    // A baseline id whose row cannot be read is no baseline either.
    scenario({ cond: evIn, baseline: null });
    expect((await load()).compare).toMatchObject({ hasBaseline: false, evGivenPct: null, evReturnedPct: 60 });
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

  describe('one-leg Close: Open answers come from the linked Open voucher (D1)', () => {
    const CLOSE_ANSWERS = { 'close.spareTyre': 'No', 'close.remoteKeySet': 'Qty 1', 'close.cleanliness': 'Yes' };
    const OPEN_ANSWERS = { 'open.spareTyre': 'Yes', 'open.remoteKeySet': 'Qty 2' };
    const voucherReads = () => callsMatching(/FROM fc_vehicle_voucher_forms WHERE id = @id/).map((c) => c.inputs.id);
    const sorted = (items: readonly string[]) => [...items].sort();

    it('linked to a one-leg Open: spare tyre Yes -> No and keys Qty 2 -> Qty 1 both bill', async () => {
      const formData = { ...CLOSE_ANSWERS, 'details.openVoucherNo': 'VF-000077' };
      scenario({
        voucherType: 'rental-st-close-passenger', formData,
        linkedVoucher: { id: 77, type: 'rental-st-open-passenger', formData: OPEN_ANSWERS },
      });
      const out = await load();
      expect(sorted(out.checklist.missingItems)).toEqual(['remoteKeySet', 'spareTyre']);
      expect(out.checklist.cleanliness).toBe('CLEAN');
      expect(voucherReads()).toEqual([42, 77]); // the link is a bound id, never interpolated
      expect(formData).toEqual({ ...CLOSE_ANSWERS, 'details.openVoucherNo': 'VF-000077' });
    });

    it('linked to a legacy two-section rental voucher: its open.* answers count the same', async () => {
      scenario({
        voucherType: 'rental-lt-close-passenger', formData: { ...CLOSE_ANSWERS, 'details.openVoucherNo': 'VF-000123' },
        linkedVoucher: { id: 123, type: 'rental-lt-passenger', formData: { ...OPEN_ANSWERS, 'close.spareTyre': 'Yes' } },
      });
      expect(sorted((await load()).checklist.missingItems)).toEqual(['remoteKeySet', 'spareTyre']);
    });

    it.each([
      ['No open voucher on record'],
      ['VF-abc'],
      ['VF-000999'], // no such row
      [''],
    ])('link %j -> no Open answers -> nothing bills as missing (D3)', async (link) => {
      scenario({
        voucherType: 'rental-st-close-passenger', formData: { ...CLOSE_ANSWERS, 'details.openVoucherNo': link },
        linkedVoucher: { id: 77, type: 'rental-st-open-passenger', formData: OPEN_ANSWERS },
      });
      expect((await load()).checklist.missingItems).toEqual([]);
      expect(voucherReads()).not.toContain(77);
    });

    it('a linked Open that was voided counts as no Open: spare tyre Yes -> No does not bill (D3)', async () => {
      scenario({
        voucherType: 'rental-st-close-passenger', formData: { ...CLOSE_ANSWERS, 'details.openVoucherNo': 'VF-000077' },
        linkedVoucher: { id: 77, type: 'rental-st-open-passenger', formData: OPEN_ANSWERS, status: 'VOID' },
      });
      expect((await load()).checklist.missingItems).toEqual([]);
    });

    it.each(['DRAFT', 'SIGNED'])('a linked %s Open still supplies the Open answers', async (status) => {
      scenario({
        voucherType: 'rental-st-close-passenger', formData: { ...CLOSE_ANSWERS, 'details.openVoucherNo': 'VF-000077' },
        linkedVoucher: { id: 77, type: 'rental-st-open-passenger', formData: OPEN_ANSWERS, status },
      });
      expect(sorted((await load()).checklist.missingItems)).toEqual(['remoteKeySet', 'spareTyre']);
    });

    it('a link to a voucher that is not an Open leg (e.g. another Close) gives no Open answers', async () => {
      scenario({
        voucherType: 'rental-st-close-passenger', formData: { ...CLOSE_ANSWERS, 'details.openVoucherNo': 'VF-000078' },
        linkedVoucher: { id: 78, type: 'rental-st-close-passenger', formData: OPEN_ANSWERS },
      });
      expect((await load()).checklist.missingItems).toEqual([]);
    });

    it('a two-section voucher keeps reading its own open.* answers and reads no other voucher', async () => {
      scenario({
        voucherType: 'rental-st-passenger',
        formData: { ...OPEN_ANSWERS, ...CLOSE_ANSWERS, 'details.openVoucherNo': 'VF-000077' },
        linkedVoucher: { id: 77, type: 'rental-st-open-passenger', formData: {} },
      });
      expect(sorted((await load()).checklist.missingItems)).toEqual(['remoteKeySet', 'spareTyre']);
      expect(voucherReads()).toEqual([42]);
    });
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
