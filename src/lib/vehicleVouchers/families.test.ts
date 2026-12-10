import { describe, expect, it } from 'vitest';
import { diagramTypeFor } from '@/lib/vehicleCondition/diagrams';
import { VOUCHER_FAMILIES, templateIdFor, vehicleClassOf, voucherTypeFor } from './families';
import { findVoucherTemplate } from './registry';
import { JOB_ONLY_VOUCHER_TYPES, VOUCHER_TYPE_IDS, type VehicleClass } from './types';

const CLASSES: readonly VehicleClass[] = ['PASSENGER', 'COMMERCIAL'];

describe('voucher families (the picker)', () => {
  it('offers three forms, in this order, with these labels', () => {
    expect(VOUCHER_FAMILIES.map((f) => f.label)).toEqual(['Short-Term Rental', 'Long-Term Rental', 'Vehicle Exchange']);
  });

  it('maps family × vehicle class onto exactly the six picker template ids', () => {
    expect(voucherTypeFor('rental-st', 'PASSENGER', 'open')).toBe('rental-st-open-passenger');
    expect(voucherTypeFor('rental-st', 'COMMERCIAL', 'open')).toBe('rental-st-open-commercial');
    expect(voucherTypeFor('rental-lt', 'PASSENGER', 'open')).toBe('rental-lt-open-passenger');
    expect(voucherTypeFor('rental-lt', 'COMMERCIAL', 'open')).toBe('rental-lt-open-commercial');
    expect(voucherTypeFor('exchange', 'PASSENGER')).toBe('exchange-passenger');
    expect(voucherTypeFor('exchange', 'COMMERCIAL')).toBe('exchange-commercial');
    const all = VOUCHER_FAMILIES.flatMap((f) => CLASSES.flatMap((c) =>
      f.id === 'exchange' ? [voucherTypeFor(f.id, c)] : (['open', 'close'] as const).map((l) => voucherTypeFor(f.id, c, l)),
    ));
    const picker = VOUCHER_TYPE_IDS.filter(
      (id) => !JOB_ONLY_VOUCHER_TYPES.includes(id) && !/^rental-(st|lt)-(passenger|commercial)$/.test(id),
    );
    expect([...all].sort()).toEqual([...picker].sort());
  });

  it('every id it picks resolves to a template of that class', () => {
    for (const family of VOUCHER_FAMILIES) {
      for (const vehicleClass of CLASSES) {
        expect(findVoucherTemplate(voucherTypeFor(family.id, vehicleClass, 'close'))?.vehicleClass).toBe(vehicleClass);
      }
    }
  });
});

describe('vehicleClassOf (the condition engine’s diagram rule)', () => {
  it.each([
    ['SEDAN', 'PASSENGER'],
    ['Hatchback', 'PASSENGER'],
    ['MPV', 'PASSENGER'],
    ['SUV', 'PASSENGER'],
    ['PANEL VAN', 'COMMERCIAL'],
    ['LORRY', 'COMMERCIAL'],
    ['Pick-up', 'COMMERCIAL'],
  ])('%s → %s', (raw, expected) => {
    expect(vehicleClassOf(raw)).toBe(expected);
  });

  it.each([[null], [undefined], [''], ['#N/A'], ['BUS'], ['MOTORCYCLE'], ['something else']])(
    'cannot tell from %s → null (the CCR is asked)',
    (raw) => {
      expect(vehicleClassOf(raw)).toBeNull();
    },
  );

  it('agrees with the diagram the condition engine draws for a known type', () => {
    for (const raw of ['SEDAN', 'MPV', 'VAN', 'TRUCK']) {
      const diagram = diagramTypeFor(raw);
      expect(vehicleClassOf(raw)).toBe(diagram === 'CAR' || diagram === 'SUV_MPV' ? 'PASSENGER' : 'COMMERCIAL');
    }
  });
});

describe('rental legs', () => {
  it('maps a rental family and leg to the one-leg id', () => {
    expect(templateIdFor('rental-st', 'PASSENGER', 'close')).toBe('rental-st-close-passenger');
    expect(templateIdFor('rental-lt', 'COMMERCIAL', 'open')).toBe('rental-lt-open-commercial');
    expect(voucherTypeFor('rental-lt', 'COMMERCIAL', 'close')).toBe('rental-lt-close-commercial');
  });
  it('still asks the class when unknown', () => {
    expect(templateIdFor('rental-lt', null, 'open')).toBeNull();
  });
  it('refuses a rental without its leg', () => {
    expect(() => templateIdFor('rental-st', 'PASSENGER')).toThrow('A rental form needs its leg (open or close)');
    expect(() => voucherTypeFor('rental-st', 'PASSENGER')).toThrow('A rental form needs its leg (open or close)');
  });
  it('leaves exchange alone', () => {
    expect(templateIdFor('exchange', 'PASSENGER')).toBe('exchange-passenger');
  });
});
