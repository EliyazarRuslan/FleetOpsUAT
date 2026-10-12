import { describe, expect, it } from 'vitest';
import {
  type Anomaly,
  type MaintenanceItem,
  anomalyTypes,
  asList,
  buildForecastSeries,
  forecastEmptyReason,
  forecastPeak,
  forecastSummary,
  scoreBandCounts,
  scoreTone,
  severityCounts,
} from './aiInsights';

const anomaly = (type: string, severity: string): Anomaly => ({ type, entity: 'SBA1234A', severity, description: '', value: 1 });
const item = (score: number) => ({ score }) as MaintenanceItem;

describe('aiInsights helpers', () => {
  it('counts anomalies per severity', () => {
    const list = [anomaly('COST_SPIKE', 'CRITICAL'), anomaly('LONG_IDLE', 'HIGH'), anomaly('LONG_IDLE', 'MEDIUM'), anomaly('LONG_IDLE', 'critical')];
    expect(severityCounts(list)).toEqual({ total: 4, critical: 2, high: 1, medium: 1 });
    expect(anomalyTypes(list)).toEqual(['COST_SPIKE', 'LONG_IDLE']);
  });

  it('maps urgency scores to tones and bands', () => {
    expect(scoreTone(85)).toBe('danger');
    expect(scoreTone(70)).toBe('danger');
    expect(scoreTone(45)).toBe('warning');
    expect(scoreTone(10)).toBe('success');
    expect(scoreBandCounts([item(90), item(50), item(30), item(5)])).toEqual({ total: 4, urgent: 1, watch: 2 });
  });

  it('treats non-array payloads as empty', () => {
    expect(asList({ error: 'x' })).toEqual([]);
    expect(asList([1, 2])).toEqual([1, 2]);
  });

  it('joins history and projection into one series', () => {
    const points = buildForecastSeries(['2026-08'], [12], ['2026-09'], { forecast: [14], lower: [10], upper: [18] });
    expect(points).toEqual([
      { month: '2026-08', actual: 12, forecast: null, lower: null, upper: null },
      { month: '2026-09', actual: null, forecast: 14, lower: 10, upper: 18 },
    ]);
  });

  it('summarises a forecast for screen readers', () => {
    expect(forecastSummary('Hire demand', [], [], (m) => m)).toBe('Hire demand forecast: no data');
    expect(forecastSummary('Hire demand', [2, 6], ['2026-09', '2026-10'], (m) => `M${m}`)).toBe(
      'Hire demand forecast over the next 2 months: average 4, peak 6 in M2026-10',
    );
  });
});

describe('forecast empty states', () => {
  const pt = (actual: number | null, forecast: number | null, upper: number | null = null) =>
    ({ month: '2026-01', actual, forecast, lower: null, upper });

  it('explains an empty series', () => {
    expect(forecastEmptyReason([], 'work orders')).toMatch(/No work orders came back from MX/);
  });

  it('explains an all-zero series', () => {
    expect(forecastEmptyReason([pt(0, null), pt(null, 0)], 'hires')).toMatch(/zero hires/);
  });

  it('is null when there is something to draw', () => {
    expect(forecastEmptyReason([pt(3, null), pt(null, 4)], 'hires')).toBeNull();
  });

  it('peaks over actual, forecast and the upper band', () => {
    expect(forecastPeak([pt(3, null), pt(null, 4, 9)])).toBe(9);
    expect(forecastPeak([])).toBe(0);
  });
});
