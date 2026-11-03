import { describe, expect, it } from 'vitest';
import { MANAGER_DRIVER_REPORTS } from './manager-drivers';
import { TOP_N, topNTitle } from '../viz';

describe('topNTitle', () => {
  it('says the chart shows only the top N', () => {
    expect(topNTitle('Jobs Assigned by Driver')).toBe(`Jobs Assigned by Driver (top ${TOP_N})`);
  });
});

describe('manager driver reports', () => {
  it('label every capped driver chart as a top-N cut, so it never silently disagrees with the Drivers count', () => {
    const capped = MANAGER_DRIVER_REPORTS.flatMap((r) => r.viz?.charts ?? []).filter((c) => c.limit === TOP_N);
    expect(capped.length).toBeGreaterThan(0);
    for (const chart of capped) expect(chart.title).toMatch(new RegExp(`\\(top ${TOP_N}\\)$`));
  });
});
