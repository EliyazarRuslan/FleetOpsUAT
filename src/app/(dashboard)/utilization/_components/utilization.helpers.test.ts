import { describe, expect, it } from 'vitest';
import type { UtilizationVehicle } from '@/server/utilization';
import { filterVehicles, showProductTabs, showTrendRanges, sortVehicles } from './utilization.helpers';

const v = (plate: string, extra: Partial<UtilizationVehicle> = {}) =>
  ({ plate, subgroup: 'Sedan', product: 'CV', mxStatus: 'AVAILABLE', foCategory: 'replacement', covers: '', ...extra }) as UtilizationVehicle;

describe('showProductTabs', () => {
  it('hides the product filter when there is at most one product', () => {
    expect(showProductTabs([])).toBe(false);
    expect(showProductTabs(['CV'])).toBe(false);
    expect(showProductTabs(['CV', 'PV'])).toBe(true);
  });
});

describe('showTrendRanges', () => {
  const today = new Date('2026-10-12T10:00:00+08:00');
  it('hides 30/90 days when there is no history or none older than 30 days', () => {
    expect(showTrendRanges(null, today)).toBe(false);
    expect(showTrendRanges(undefined, today)).toBe(false);
    expect(showTrendRanges('2026-09-20', today)).toBe(false);
  });
  it('shows them once snapshots go back more than 30 days', () => {
    expect(showTrendRanges('2026-09-01', today)).toBe(true);
  });
});

describe('filterVehicles', () => {
  const rows = [v('SBA1234A', { subgroup: 'Van', covers: 'SGX9' }), v('SKB77C', { subgroup: 'Sedan' })];
  it('matches plate, subgroup and covered plate, case-insensitively', () => {
    expect(filterVehicles(rows, 'sba').map((r) => r.plate)).toEqual(['SBA1234A']);
    expect(filterVehicles(rows, 'sedan').map((r) => r.plate)).toEqual(['SKB77C']);
    expect(filterVehicles(rows, 'SGX9').map((r) => r.plate)).toEqual(['SBA1234A']);
    expect(filterVehicles(rows, '')).toHaveLength(2);
  });
});

describe('sortVehicles', () => {
  const rows = [v('B1', { subgroup: 'Van' }), v('A2', { subgroup: 'Sedan' }), v('C3', { subgroup: 'Bus' })];
  it('sorts by the chosen field in either direction without mutating', () => {
    expect(sortVehicles(rows, { field: 'plate', dir: 1 }).map((r) => r.plate)).toEqual(['A2', 'B1', 'C3']);
    expect(sortVehicles(rows, { field: 'subgroup', dir: -1 }).map((r) => r.plate)).toEqual(['B1', 'A2', 'C3']);
    expect(rows.map((r) => r.plate)).toEqual(['B1', 'A2', 'C3']);
  });
  it('keeps input order with no sort', () => {
    expect(sortVehicles(rows, null)).toEqual(rows);
  });
});
