import { describe, expect, it } from 'vitest';
import type { MonthlyHours } from '@/lib/limousineAnalytics';
import { entityNamesFor, hoursChart, reportYears, toggleEntity, visibleEntitiesOf } from './analyticsView';

const row = (name: string, month: string, hours: number): MonthlyHours => ({ name, month, hours } as MonthlyHours);

const ROWS = [
  row('bob', '2026-01', 2),
  row('Alice', '2026-01', 1.5),
  row('Alice', '2026-01', 0.5),
  row('Alice', '2026-03', 4),
  row('Carl', '2025-12', 3),
];

describe('analyticsView', () => {
  it('lists years newest first, always including the current one', () => {
    expect(reportYears(ROWS, 2027)).toEqual([2027, 2026, 2025]);
    expect(reportYears([], 2026)).toEqual([2026]);
  });

  it('names the entities with hours in the year, case-insensitively A→Z', () => {
    expect(entityNamesFor(ROWS, 2026)).toEqual(['Alice', 'bob']);
    expect(entityNamesFor(ROWS, 2024)).toEqual([]);
  });

  it('shows every entity until some are picked, then only those in list order', () => {
    expect(visibleEntitiesOf(['Alice', 'bob'], null)).toEqual(['Alice', 'bob']);
    expect(visibleEntitiesOf(['Alice', 'bob'], ['bob', 'Zed'])).toEqual(['bob']);
  });

  it('toggles one entity', () => {
    expect(toggleEntity(['Alice', 'bob'], 'bob')).toEqual(['Alice']);
    expect(toggleEntity(['Alice'], 'bob')).toEqual(['Alice', 'bob']);
  });

  it('sums hours per selected month and entity, months in calendar order', () => {
    const chart = hoursChart(ROWS, 2026, [3, 1, 13], ['Alice', 'bob']);
    expect(chart.rows).toHaveLength(4);
    expect(chart.data).toEqual([
      { month: 'Jan', series0: 2, series1: 2 },
      { month: 'Mar', series0: 4, series1: 0 },
    ]);
  });

  it('draws nothing outside the selection', () => {
    expect(hoursChart(ROWS, 2026, [2], ['Alice']).rows).toEqual([]);
  });
});
