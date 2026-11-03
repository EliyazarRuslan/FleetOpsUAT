import { describe, expect, it } from 'vitest';
import { poolOptionalColumns, poolVisibleColumnCount } from './poolColumns';
import type { ReplacementVehicle } from './poolTypes';

const row = (patch: Partial<ReplacementVehicle>) => ({ id: '1', vehicle: 'SAB1A', ...patch }) as ReplacementVehicle;
const NARROW = { xl: false, remarks: false, ord: false, wide: false };
const XL = { ...NARROW, xl: true };
const WIDEST = { xl: true, remarks: true, ord: true, wide: true };

describe('poolOptionalColumns', () => {
  it('hides allocation and car park when every row is blank', () => {
    expect(poolOptionalColumns([row({ allocation: null, carParkLocation: '  ' })])).toEqual({ allocation: false, carPark: false });
  });
  it('shows a column once any row has a value', () => {
    expect(poolOptionalColumns([row({}), row({ allocation: 'GBCR', carParkLocation: 'B2' })])).toEqual({ allocation: true, carPark: true });
  });
});

describe('poolVisibleColumnCount', () => {
  const both = { allocation: true, carPark: true };
  it('counts only the always-visible columns at 1024–1279px', () => {
    expect(poolVisibleColumnCount(both, false, NARROW)).toBe(5);
    expect(poolVisibleColumnCount(both, true, NARROW)).toBe(6);
  });
  it('adds Make & model and Days out at 1280–1399px', () => {
    expect(poolVisibleColumnCount(both, false, XL)).toBe(7);
    expect(poolVisibleColumnCount(both, true, XL)).toBe(8);
  });
  it('adds Remarks, then ORD, as the viewport widens', () => {
    expect(poolVisibleColumnCount(both, false, { ...XL, remarks: true })).toBe(8);
    expect(poolVisibleColumnCount(both, false, { ...XL, remarks: true, ord: true })).toBe(9);
  });
  it('adds Standby plus the optional Allocation / Car park at the widest tier', () => {
    expect(poolVisibleColumnCount({ allocation: false, carPark: false }, false, WIDEST)).toBe(10);
    expect(poolVisibleColumnCount(both, true, WIDEST)).toBe(13);
  });
});
