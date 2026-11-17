import { describe, expect, it } from 'vitest';
import { drivenLine, odometerOf } from './drivenLine';
import type { VoucherConditions } from './useVoucherConditions';

describe('drivenLine', () => {
  it('formats km driven', () =>
    expect(drivenLine(10000, 11234, 'Driven during service')).toEqual({ text: 'Driven during service: 1,234 km', warn: false }));
  it('warns when the later reading is lower', () =>
    expect(drivenLine(11234, 10000, 'x')).toEqual({ text: 'Mileage is lower than at the earlier stage. Please re-check.', warn: true }));
  it('says nothing until both readings exist', () => {
    expect(drivenLine(null, 5, 'x')).toBeNull();
    expect(drivenLine(5, null, 'x')).toBeNull();
  });
});

const data = (over: Partial<VoucherConditions>): VoucherConditions => ({
  enabled: true, loading: false, error: false, conditions: new Map(), prefill: new Map(), drafts: new Map(), confirms: new Map(), ...over,
});
const draft = (km: number | null) => ({ payload: { odometerKm: km }, savedAt: 1 }) as unknown as VoucherConditions['drafts'] extends ReadonlyMap<string, infer V> ? V : never;
const saved = (km: number | null) => ({ sectionKey: 'cust-in', condition: { odometerKm: km } }) as unknown as VoucherConditions['conditions'] extends ReadonlyMap<string, infer V> ? V : never;

describe('odometerOf', () => {
  it('draft wins over the server copy', () =>
    expect(odometerOf(data({ drafts: new Map([['cust-in', draft(500)]]), conditions: new Map([['cust-in', saved(400)]]) }), 'cust-in')).toBe(500));
  it('server copy when there is no draft', () =>
    expect(odometerOf(data({ conditions: new Map([['cust-in', saved(400)]]) }), 'cust-in')).toBe(400));
  it('null when neither', () => expect(odometerOf(data({}), 'cust-in')).toBeNull());
});
