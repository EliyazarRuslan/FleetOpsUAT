import { describe, expect, it } from 'vitest';
import { axisLabel, replacementPoolStats } from './fleetDashboard.helpers';

describe('replacementPoolStats', () => {
  it('weights the average days out by vehicle count', () => {
    expect(replacementPoolStats([
      { status: 'REPLACEMENT', count: 3, avgDaysOut: 10 },
      { status: 'WORKSHOP', count: 1, avgDaysOut: 50 },
    ])).toEqual({ vehiclesOut: 4, avgDaysOut: 20 });
  });

  it('is zero for an empty pool', () => {
    expect(replacementPoolStats([])).toEqual({ vehiclesOut: 0, avgDaysOut: 0 });
  });
});

describe('axisLabel', () => {
  it('keeps short names and clips long ones', () => {
    expect(axisLabel('HIACE')).toBe('HIACE');
    expect(axisLabel('A'.repeat(40), 10)).toBe(`${'A'.repeat(9)}…`);
  });
});
