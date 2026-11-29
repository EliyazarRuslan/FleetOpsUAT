import { describe, expect, it } from 'vitest';
import { summariseVitals } from './vitalsSummary';

const line = (o: Record<string, unknown>) => `0|fleetops-web | [web-vitals] ${JSON.stringify(o)}`;

describe('summariseVitals', () => {
  it('groups by surface, page and metric with p75 and % poor', () => {
    const lines = [
      ...[1000, 2000, 3000, 5000].map((value) =>
        line({ at: 't', surface: 'mobile', name: 'LCP', value, rating: value > 4000 ? 'poor' : 'good', page: '/m/jobs' }),
      ),
      line({ at: 't', surface: 'web', name: 'INP', value: 90, rating: 'good', page: '/command-center' }),
      'some other log line',
      '[web-vitals] {broken json',
      line({ at: 't', surface: 'web', name: 'LCP', value: -5, rating: 'good', page: '/x' }),
    ];
    const rows = summariseVitals(lines);
    expect(rows).toEqual([
      { surface: 'mobile', page: '/m/jobs', metric: 'LCP', samples: 4, p75: 3000, poorPct: 25 },
      { surface: 'web', page: '/command-center', metric: 'INP', samples: 1, p75: 90, poorPct: 0 },
    ]);
  });

  it('can hide pages with too few samples to mean anything', () => {
    const lines = [line({ at: 't', surface: 'web', name: 'CLS', value: 0.3, rating: 'poor', page: '/a' })];
    expect(summariseVitals(lines, 5)).toEqual([]);
  });
});
