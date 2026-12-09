import { describe, expect, it } from 'vitest';
import { chauffeurCostBase, chauffeurCustomerCharge, pickedSubconCost, subconSheetIds } from './chauffeurCostPricing';

const facts = { input: { serviceType: 'DISPOSAL' as const, pickupDate: '2026-12-02', pickupTime: '09:00', dropoffDate: null, dropoffTime: '17:00' }, accountId: 'a1', enteringMalaysia: false };
const idle = { isError: false, error: null };

describe('chauffeurCostBase', () => {
  it('nothing to price without facts; loading until holidays arrive', () => {
    expect(chauffeurCostBase(null, idle, idle)).toBeNull();
    expect(chauffeurCostBase(facts as never, idle, idle)).toBeNull();
  });
  it('a failed holiday load becomes the reason', () => {
    expect(chauffeurCostBase(facts as never, { isError: true, error: new Error('no holidays') }, idle)).toEqual({ ok: false, error: 'no holidays' });
  });
  it('waits for additional charges only when entering Malaysia', () => {
    const holidays = { ...idle, data: { data: [{ date: '2026-12-25' }] } };
    expect(chauffeurCostBase({ ...facts, enteringMalaysia: true } as never, holidays, idle)).toBeNull();
    const base = chauffeurCostBase(facts as never, holidays, idle);
    expect(base && 'holidays' in base && base.holidays.has('2026-12-25')).toBe(true);
  });
});

describe('chauffeurCustomerCharge', () => {
  it('passes a base failure through and surfaces a general-rates failure', () => {
    const failed = { ok: false as const, error: 'x' };
    expect(chauffeurCustomerCharge(facts as never, failed, { general: idle, master: idle, hasMaster: false })).toBe(failed);
    const base = { holidays: new Set<string>(), additional: [] };
    expect(chauffeurCustomerCharge(facts as never, base, { general: { isError: true, error: new Error('g') }, master: idle, hasMaster: false })).toEqual({ ok: false, error: 'g' });
  });
});

describe('subcon helpers', () => {
  it('loads every sheet when comparing, else the picked one', () => {
    expect(subconSheetIds(true, true, [{ id: 's1', name: 'A' }, { id: 's2', name: 'B' }], 's1')).toEqual(['s1', 's2']);
    expect(subconSheetIds(true, false, undefined, 's1')).toEqual(['s1']);
    expect(subconSheetIds(false, false, undefined, 's1')).toEqual([]);
  });
  it('picks the subcon cost from the comparison, or its own sheet', () => {
    const cost = { ok: false as const, error: 'e' };
    expect(pickedSubconCost({ hasFacts: true, subconId: 's2', compareSubcons: true, quotes: [{ subcon: { id: 's2', name: 'B' }, cost }], single: () => null })).toBe(cost);
    expect(pickedSubconCost({ hasFacts: true, subconId: 's1', compareSubcons: false, quotes: null, single: () => cost })).toBe(cost);
    expect(pickedSubconCost({ hasFacts: true, subconId: null, compareSubcons: false, quotes: null, single: () => cost })).toBeNull();
  });
});
