import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

type Category = 'SERVICING' | 'TYRES' | 'BRAKES' | 'BATTERY';
type Status = 'NOT_CONFIGURED' | 'NOT_DUE' | 'DUE_SOON' | 'DUE' | 'OVERDUE' | 'NEEDS_DATA';

const CATEGORIES: Category[] = ['SERVICING', 'TYRES', 'BRAKES', 'BATTERY'];
const iso = (offset: number) => fakeDate(offset).slice(0, 10);

function plan(category: Category, status: Status, i: number, stale: boolean) {
  const configured = status !== 'NOT_CONFIGURED';
  const daysRemaining = status === 'OVERDUE' ? -12 : status === 'DUE' ? 3 : status === 'DUE_SOON' ? 21 : 95;
  return {
    category,
    revision: 1,
    intervalMonths: configured ? (category === 'SERVICING' ? 6 : 12) : null,
    intervalKm: configured ? (category === 'SERVICING' ? 10000 : 20000) : null,
    lastDate: configured && status !== 'NEEDS_DATA' ? iso(-150 - i * 4) : null,
    lastKm: configured && status !== 'NEEDS_DATA' ? 32000 + i * 2800 : null,
    nextDate: configured && status !== 'NEEDS_DATA' ? iso(daysRemaining) : null,
    nextKm: configured && status !== 'NEEDS_DATA' ? 42000 + i * 2800 : null,
    warningDays: 30,
    warningKm: 1000,
    scheduledDate: category === 'SERVICING' && i % 4 === 1 ? iso(5) : null,
    workshop: category === 'SERVICING' && i % 4 === 1 ? FAKE.workshops[i % FAKE.workshops.length] : null,
    source: 'FLEETOPS',
    assessment: {
      status,
      daysRemaining: configured ? daysRemaining : null,
      kmRemaining: configured ? 1800 : null,
      mileageNeedsUpdate: stale,
      reasons: status === 'NEEDS_DATA' ? ['Service date baseline needed', 'Mileage reading is older than 30 days'] : status === 'OVERDUE' ? ['Due date has passed.'] : [],
    },
  };
}

const MATRIX: Status[][] = [
  ['OVERDUE', 'NOT_DUE', 'DUE_SOON', 'NOT_DUE'],
  ['DUE', 'NOT_DUE', 'NOT_DUE', 'NEEDS_DATA'],
  ['NOT_DUE', 'DUE_SOON', 'NOT_DUE', 'NOT_DUE'],
  ['DUE_SOON', 'NOT_CONFIGURED', 'NOT_CONFIGURED', 'NOT_DUE'],
  ['NOT_DUE', 'NOT_DUE', 'OVERDUE', 'NOT_DUE'],
  ['NEEDS_DATA', 'NOT_DUE', 'NOT_DUE', 'DUE'],
  ['NOT_DUE', 'NOT_DUE', 'NOT_DUE', 'NOT_DUE'],
  ['DUE', 'DUE_SOON', 'NOT_DUE', 'NOT_DUE'],
];
const STALE = new Set([1, 5]);

function vehicle(i: number) {
  const stale = STALE.has(i);
  return {
    id: `mv-${i}`,
    vehicleNumber: FAKE.plates[i],
    model: FAKE.models[i % FAKE.models.length],
    cceOwner: i === 3 ? null : FAKE.people[i % 6],
    mileage: {
      km: 36000 + i * 2900,
      date: stale ? iso(-52) : iso(-6 - i),
      source: stale ? 'Fleet sheet' : 'Job reading',
    },
    plans: CATEGORIES.map((c, k) => plan(c, MATRIX[i][k], i, stale)),
  };
}

const VEHICLES = Array.from({ length: MATRIX.length }, (_, i) => vehicle(i));

const detail = {
  ...VEHICLES[0],
  history: [
    { id: 'h1', category: 'SERVICING', date: iso(-150), km: 32000, outcome: 'SERVICE', notes: 'Oil and filter changed. Cabin filter replaced.', performedBy: 'Brenda Lim' },
    { id: 'h2', category: 'TYRES', date: iso(-210), km: 27800, outcome: 'INSPECTION', notes: 'Tread depth fine on all four tyres.', performedBy: 'Calvin Ong' },
    { id: 'h3', category: 'BATTERY', date: iso(-330), km: 19400, outcome: 'REPLACEMENT', notes: 'Battery replaced under warranty.', performedBy: 'Daphne Koh' },
  ],
};

const api = [
  { match: '/api/maintenance', method: 'GET', body: { success: true, data: VEHICLES, meta: { total: 384, page: 1, pageSize: 50 } } },
  { match: /^\/api\/maintenance\/mv-0/, method: 'GET', body: { success: true, data: detail } },
];

export const scenes: Scene[] = [
  {
    id: 'maintenance-list',
    kind: 'desktop',
    path: '/maintenance',
    api,
    prepare: async (page) => {
      await page.getByRole('table').first().waitFor();
    },
    marks: [
      { n: 1, selector: 'input[placeholder="Plate, model or CCE"]' },
      { n: 2, selector: '#maintenance-item' },
      { n: 3, selector: '#maintenance-due-status' },
      { n: 4, selector: '[role="status"]:has-text("need a mileage update")' },
      { n: 5, selector: 'tbody tr:first-child td:nth-child(3)' },
      { n: 6, selector: 'tbody tr:first-child button:has-text("Manage")' },
    ],
  },
  {
    id: 'maintenance-vehicle',
    kind: 'desktop',
    path: '/maintenance?vehicle=mv-0',
    api,
    prepare: async (page) => {
      await page.getByRole('heading', { name: FAKE.plates[0] }).waitFor();
    },
    marks: [
      { n: 1, selector: 'button:has-text("Update mileage")' },
      { n: 2, selector: 'article:has-text("Routine servicing")' },
      { n: 3, selector: 'article:has-text("Routine servicing") button:has-text("Configure")' },
      { n: 4, selector: 'article:has-text("Routine servicing") button:has-text("Schedule")' },
      { n: 5, selector: 'article:has-text("Routine servicing") button:has-text("Complete")' },
    ],
  },
];
