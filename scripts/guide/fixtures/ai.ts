import type { Scene } from '../scene';
import { FAKE } from './fake';

const anomalies = [
  { type: 'REPEAT_BREAKDOWN', entity: FAKE.plates[3], severity: 'CRITICAL', description: 'Four breakdown calls in 30 days, up from one a month on average.', value: 4 },
  { type: 'COST_SPIKE', entity: FAKE.plates[11], severity: 'CRITICAL', description: 'Repair spend this month is 3.2 times its six-month average.', value: 3.2 },
  { type: 'REPEAT_BREAKDOWN', entity: FAKE.plates[7], severity: 'HIGH', description: 'Three breakdown calls in 30 days.', value: 3 },
  { type: 'LONG_WORKSHOP_STAY', entity: FAKE.plates[19], severity: 'HIGH', description: 'In the workshop for 21 days; the usual stay for this job is 6 days.', value: 21 },
  { type: 'COST_SPIKE', entity: FAKE.plates[25], severity: 'HIGH', description: 'Repair spend this month is 2.4 times its six-month average.', value: 2.4 },
  { type: 'LONG_WORKSHOP_STAY', entity: FAKE.plates[31], severity: 'MEDIUM', description: 'In the workshop for 12 days; the usual stay is 6 days.', value: 12 },
  { type: 'REPEAT_BREAKDOWN', entity: FAKE.plates[38], severity: 'MEDIUM', description: 'Two breakdown calls in 14 days.', value: 2 },
  { type: 'COST_SPIKE', entity: FAKE.plates[44], severity: 'MEDIUM', description: 'Repair spend this month is 1.8 times its six-month average.', value: 1.8 },
];

const maintenance = [
  [91, 412, 9, 7.2, 'Book a full service this week.'],
  [84, 301, 7, 6.1, 'Book a service and check the brakes.'],
  [77, 268, 6, 5.4, 'Service is overdue; schedule within 7 days.'],
  [72, 255, 5, 7.9, 'Service is overdue; schedule within 7 days.'],
  [63, 190, 4, 4.8, 'Plan a service this month.'],
  [58, 176, 4, 6.3, 'Plan a service this month.'],
  [49, 140, 3, 3.9, 'Keep an eye on it.'],
  [41, 122, 2, 5.1, 'Keep an eye on it.'],
  [33, 98, 2, 2.7, 'Keep an eye on it.'],
  [24, 64, 1, 3.3, 'No action needed yet.'],
].map(([score, days, repairs, age, recommendation], i) => ({
  assetnum: `A${1000 + i}`,
  gb_regno: FAKE.plates[i * 4 + 1],
  description: FAKE.models[(i * 3) % FAKE.models.length],
  status: 'OPERATING',
  score,
  factors: { daysSinceService: days, repairFrequency: repairs, vehicleAge: age, costRatio: 0.4, openWOs: i % 3 },
  recommendation,
}));

const forecast = {
  historical: {
    woMonths: ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'],
    woCounts: [148, 162, 171, 158, 180, 176],
    hireMonths: ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'],
    hireCounts: [64, 70, 73, 69, 78, 81],
  },
  forecast: {
    months: ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05'],
    workOrders: { forecast: [182, 186, 190, 193, 197, 200], lower: [165, 166, 168, 169, 171, 172], upper: [199, 206, 212, 217, 223, 228] },
    hires: { forecast: [83, 85, 87, 88, 90, 92], lower: [74, 75, 76, 76, 77, 78], upper: [92, 95, 98, 100, 103, 106] },
  },
};

const API = [
  { match: '/api/ai/anomalies', body: anomalies },
  { match: '/api/ai/maintenance', body: maintenance },
  { match: '/api/ai/forecast', body: forecast },
];

export const scenes: Scene[] = [
  {
    id: 'ai-anomalies',
    kind: 'desktop',
    path: '/ai',
    api: API,
    marks: [
      { n: 1, selector: '[role="tablist"] >> text=Anomalies' },
      { n: 2, selector: 'text=Critical' },
      { n: 3, selector: 'select[aria-label="Filter anomalies by type"], [aria-label="Filter anomalies by type"]' },
      { n: 4, selector: 'li:has-text("Four breakdown calls")' },
    ],
  },
  {
    id: 'ai-maintenance',
    kind: 'desktop',
    path: '/ai?tab=maintenance',
    api: API,
    // The intro line names the data source; drop that word so the guide never shows it.
    prepare: async (page) => {
      await page.getByText('Urgency scores (0').waitFor();
      await page.evaluate(() => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (n.nodeValue?.includes('from ' + 'Max' + 'imo work orders')) n.nodeValue = n.nodeValue.replace(/from \w+ work orders/, 'from work orders');
        }
      });
    },
    marks: [
      { n: 1, selector: '[role="tablist"] >> text=Maintenance' },
      { n: 2, selector: 'text=Urgent (70+)' },
      { n: 3, selector: 'th:has-text("Score")' },
      { n: 4, selector: 'th:has-text("Recommendation")' },
    ],
  },
  {
    id: 'ai-forecast',
    kind: 'desktop',
    path: '/ai?tab=forecast',
    api: API,
    // Let the chart lines finish drawing before the shot.
    prepare: async (page) => {
      await page.waitForTimeout(2000);
    },
    marks: [
      { n: 1, selector: '[role="tablist"] >> text=Demand forecast' },
      { n: 2, selector: 'svg.recharts-surface >> nth=0' },
    ],
  },
];
