import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

// [subgroup, product, total, mxHired, foReplacement, foShortTerm, committed]
const GROUP_SEEDS: [string, string, number, number, number, number, number][] = [
  ['Compact sedan', 'PC', 78, 57, 2, 1, 1],
  ['Executive sedan', 'PC', 44, 31, 1, 0, 1],
  ['Hybrid sedan', 'PC', 36, 27, 1, 1, 0],
  ['SUV', 'PC', 29, 20, 1, 0, 1],
  ['MPV', 'PC', 31, 21, 1, 1, 1],
  ['Light van', 'CV', 52, 41, 1, 0, 1],
  ['Large van', 'CV', 24, 18, 1, 0, 0],
  ['Lorry', 'CV', 14, 9, 0, 0, 0],
];

const rate = (n: number, d: number) => (d > 0 ? parseFloat(((n / d) * 100).toFixed(1)) : 0);

function group(subgroup: string, product: string, total: number, mx: number, fr: number, fs: number, committed: number) {
  const utilized = mx + fr + fs;
  return { subgroup, product, total, mxHired: mx, foReplacement: fr, foShortTerm: fs, committed, utilized, mxRate: rate(mx, total), combinedRate: rate(utilized, total) };
}

const groups = GROUP_SEEDS.map((s) => group(...s));
const sum = (k: 'total' | 'mxHired' | 'foReplacement' | 'foShortTerm' | 'committed' | 'utilized') => groups.reduce((a, g) => a + g[k], 0);
const totals = {
  subgroup: 'Total', product: 'ALL', total: sum('total'), mxHired: sum('mxHired'), foReplacement: sum('foReplacement'),
  foShortTerm: sum('foShortTerm'), committed: sum('committed'), utilized: sum('utilized'),
  mxRate: rate(sum('mxHired'), sum('total')), combinedRate: rate(sum('utilized'), sum('total')),
};

const vehicle = (i: number, over: Record<string, unknown>) => ({
  plate: FAKE.plates[i], subgroup: GROUP_SEEDS[i % GROUP_SEEDS.length][0], product: GROUP_SEEDS[i % GROUP_SEEDS.length][1],
  mxStatus: 'IDLE', mxHired: false, foCategory: null, utilized: false, covers: null, ...over,
});

let plateIdx = 10;
const fromSeeds = (col: 4 | 5 | 6, over: (n: number) => Record<string, unknown>) =>
  GROUP_SEEDS.flatMap((g) =>
    Array.from({ length: g[col] }, () => {
      const i = plateIdx++;
      return vehicle(i, { subgroup: g[0], product: g[1], ...over(i) });
    }),
  );
const adjustments = [
  ...fromSeeds(4, (i) => ({ foCategory: 'replacement', utilized: true, covers: FAKE.plates[30 + (i % 8)] })),
  ...fromSeeds(5, () => ({ foCategory: 'short-term', utilized: true })),
];
const committed = fromSeeds(6, (i) => ({ foCategory: 'committed', covers: i % 2 ? FAKE.plates[40 + (i % 5)] : null }));
const conflicts = [50, 51].map((i) => vehicle(i, { mxStatus: 'HIRED', mxHired: true, foCategory: 'replacement', utilized: true, covers: FAKE.plates[34 + (i % 4)] }));

const report = {
  asOf: fakeDate(0, '09:58'),
  source: ['maxi', 'mo-live'].join(''),
  mirrorSyncedAt: null,
  products: ['PC', 'CV'],
  groups,
  totals,
  adjustments,
  committed,
  conflicts,
  unknownPlates: [],
};

const trend = Array.from({ length: 29 }, (_, i) => {
  const mx = 69.2 + Math.sin(i / 3) * 0.9 + i * 0.03;
  return { date: fakeDate(-28 + i).slice(0, 10), mxRate: parseFloat(mx.toFixed(1)), combinedRate: parseFloat((mx + 5.6 + Math.cos(i / 4) * 0.5).toFixed(1)) };
});

const api = [
  { match: '/api/utilization', method: 'GET', body: { success: true, data: report } },
  { match: '/api/utilization/trend', body: { success: true, data: trend, earliest: fakeDate(-28).slice(0, 10) } },
];

export const scenes: Scene[] = [
  {
    id: 'utilization-overview',
    kind: 'desktop',
    path: '/utilization',
    api,
    prepare: async (page) => {
      await page.getByText('Combined utilization').first().waitFor();
      await page.waitForTimeout(1800);
    },
    marks: [
      { n: 1, selector: '[role="tablist"][aria-label="Product"]' },
      { n: 2, selector: 'button:has-text("Refresh")' },
      { n: 3, selector: ':text-is("MX hired out")' },
      { n: 4, selector: ':text-is("FleetOps adjustment")' },
      { n: 5, selector: ':text-is("Combined utilization")' },
      { n: 6, selector: ':text-is("Committed")' },
      { n: 7, selector: 'section[aria-label="Status conflicts"]' },
    ],
  },
  {
    id: 'utilization-breakdown',
    kind: 'desktop',
    path: '/utilization',
    api,
    prepare: async (page) => {
      await page.getByText('Utilization by subgroup').first().waitFor();
      await page.waitForTimeout(1800);
      await page.evaluate(() => {
        const h = Array.from(document.querySelectorAll('h2')).find((e) => e.textContent?.trim() === 'Utilization by subgroup');
        h?.scrollIntoView({ block: 'start' });
        const main = document.querySelector('main') as HTMLElement | null;
        if (main && h) main.scrollTop -= 24;
      });
    },
    marks: [
      { n: 1, selector: 'h2:text-is("Utilization by subgroup")' },
      { n: 2, selector: 'th:has-text("Combined %")' },
      { n: 3, selector: 'th:has-text("FO out")' },
      { n: 4, selector: 'h2:text-is("Utilization over time")' },
    ],
  },
  {
    id: 'utilization-adjustments',
    kind: 'desktop',
    path: '/utilization',
    api,
    prepare: async (page) => {
      await page.getByText('FleetOps adjustments (').first().waitFor();
      await page.evaluate(() => {
        const h = Array.from(document.querySelectorAll('h2')).find((e) => e.textContent?.startsWith('FleetOps adjustments'));
        h?.scrollIntoView({ block: 'start' });
        const main = document.querySelector('main') as HTMLElement | null;
        if (main && h) main.scrollTop -= 24;
      });
    },
    marks: [
      { n: 1, selector: 'h2:has-text("FleetOps adjustments")' },
      { n: 2, selector: 'input[aria-label="Search FleetOps adjustments"]' },
      { n: 3, selector: 'th:has-text("Category")' },
      { n: 4, selector: 'th:has-text("Covering")' },
      { n: 5, selector: 'h2:has-text("Reserved vehicles")' },
    ],
  },
];
