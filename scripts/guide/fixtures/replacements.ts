import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

const day = (offset: number) => fakeDate(offset).slice(0, 10);

type PoolSeed = [category: string, status: string, outDays: number | null, coversIdx: number | null, ready: number | null, remarks: string | null];

// category, status, days out, index of the contract vehicle covered, ready-to-return offset, remarks
const POOL_SEEDS: PoolSeed[] = [
  ['Small Sedan', 'Replacement', 18, 30, 4, 'Customer car in for gearbox repair.'],
  ['Small Sedan', 'Available', null, null, null, null],
  ['Small Sedan', 'Workshop', null, null, null, 'Brake pads and wash.'],
  ['Small Sedan', 'Replacement', 6, 31, 9, null],
  ['Big Sedan', 'Replacement', 33, 32, -2, 'Awaiting parts from the dealer.'],
  ['Big Sedan', 'Available', null, null, null, null],
  ['Big Sedan', 'Reserved For Replacement', null, null, null, 'Held for a Monday hand-over.'],
  ['MPV', 'Replacement', 11, 33, 2, null],
  ['MPV', 'Available', null, null, null, null],
  ['MPV', 'Short Term', 4, null, null, 'Short rental, returns Friday.'],
  ['SUV', 'Available', null, null, null, null],
  ['SUV', 'Pending QC', null, null, null, 'Back from rental, QC check due.'],
];

function poolVehicle(i: number) {
  const [category, status, outDays, coversIdx, ready, remarks] = POOL_SEEDS[i];
  return {
    id: `pool-${i}`,
    allocation: null,
    category,
    obuUnit: null,
    vehicle: FAKE.plates[40 + i],
    makeModel: FAKE.models[(i * 2 + 1) % FAKE.models.length],
    colour: ['White', 'Silver', 'Black', 'Grey'][i % 4],
    ord: null,
    status,
    newRemarks: null,
    vepInstall: null,
    dateOut: outDays == null ? null : day(-outDays),
    daysOut: outDays,
    dateReadyToReturn: ready == null ? null : day(ready),
    remarks,
    carParkLocation: null,
    carParkDriver: null,
    inCarCamera: null,
    ownership: 'GBCR',
    mileage: 18000 + i * 2300,
    location: null,
    replacementReason: coversIdx != null ? 'Workshop repair' : null,
    le: null,
    customer: coversIdx != null ? FAKE.companies[(coversIdx + 3) % FAKE.companies.length] : null,
    reservationDate: null,
    testDriveDate: null,
    rollOutDate: null,
    rentalPeriodSt: status === 'Short Term' ? '5 days' : null,
    rentalPeriodLt: null,
    replacementFor: coversIdx != null ? FAKE.plates[coversIdx] : null,
  };
}

const POOL = Array.from({ length: POOL_SEEDS.length }, (_, i) => poolVehicle(i));

const poolApi = [
  {
    match: '/api/fleet/replacements',
    method: 'GET',
    body: { success: true, data: POOL, stats: { total: 71, available: 24, replacementOut: 22, workshop: 8, reserved: 6, shortTerm: 5 } },
  },
  {
    match: '/api/pool-categories',
    body: {
      success: true,
      data: ['Small Sedan', 'Big Sedan', 'MPV', 'SUV'].map((name, i) => ({ name, count: 20 - i * 3, managed: true })),
    },
  },
  {
    match: '/api/fleet/replacements/chains',
    body: {
      success: true,
      data: {
        chains: {
          [FAKE.plates[32]]: {
            rootVehicle: FAKE.plates[32],
            hopCount: 2,
            totalDaysCovered: 33,
            currentCover: FAKE.plates[44],
            hops: [],
          },
        },
        loads: {},
      },
    },
  },
  { match: '/api/vehicle-availability/locate', body: { success: true, data: [] } },
];

const REG_ROWS = [
  ['Available', 'Available', null, 'Lv3 A'],
  ['Available', 'Available', null, 'Lv3 B'],
  ['Available', 'Workshop', -9, null],
  ['Available', 'Test Drive', -2, 'Lv2'],
  ['Pending', 'Reserved For Replacement', null, 'Lv3 C'],
  ['Pending', 'Workshop', -14, null],
  ['Staff', 'Short Term', -5, null],
  ['Staff', 'Available', null, 'Lv1'],
] as const;

function registerRow(i: number) {
  const [category, status, out, parking] = REG_ROWS[i];
  const plate = FAKE.plates[48 + i];
  return {
    id: 500 + i,
    sourceTab: 'AVAILABLE',
    category,
    parking,
    obuUnit: null,
    vehicleNo: plate,
    makeModel: FAKE.models[(i * 3 + 2) % FAKE.models.length],
    colour: ['White', 'Silver', 'Black'][i % 3],
    ordDate: null,
    status,
    ageYears: String(1 + (i % 4)),
    mileage: String(12000 + i * 4100),
    contractEndDate: null,
    vepInstall: null,
    dateOut: out == null ? null : day(out),
    daysOut: out == null ? null : String(-out),
    dateReadyToReturn: null,
    remarks: status === 'Workshop' ? 'In for servicing' : null,
    cartrack: null,
    carParkLocation: null,
    inCarCamera: null,
    ownership: null,
    location: null,
    replacementInfo: null,
    le: null,
    customer: null,
    reservationDate: null,
    testDriveDatetime: null,
    rollOutDate: null,
    rentalPeriodSt: null,
    rentalPeriodLt: null,
    company: null,
    sales: null,
  };
}

const REGISTER = Array.from({ length: REG_ROWS.length }, (_, i) => registerRow(i));

const registerApi = [
  {
    match: '/api/vehicle-availability',
    method: 'GET',
    body: {
      success: true,
      data: REGISTER,
      stats: {
        total: 86,
        byStatus: { Available: 41, Workshop: 17, 'Test Drive': 6, 'Short Term': 9, 'Reserved For Replacement': 8, 'Confirmed to Dispose': 5 },
        byCategory: { Available: 52, Pending: 21, Staff: 13 },
      },
    },
  },
  {
    match: '/api/pool-categories',
    body: { success: true, data: ['Available', 'Pending', 'Staff'].map((name, i) => ({ name, count: 30 - i * 8, managed: true })) },
  },
  {
    match: '/api/vehicle-availability/locate',
    body: {
      success: true,
      data: [
        { vehicleNo: FAKE.plates[50], tab: 'available', status: 'Workshop', detail: 'Available' },
        { vehicleNo: FAKE.plates[50], tab: 'standby', status: 'Workshop', detail: 'Small Sedan' },
        { vehicleNo: FAKE.plates[50], tab: 'pool', status: 'Workshop', detail: null },
      ],
    },
  },
];

export const scenes: Scene[] = [
  {
    id: 'replacements-pool',
    kind: 'desktop',
    path: '/replacements',
    api: poolApi,
    prepare: async (page) => {
      await page.getByText('Small Sedan').first().waitFor();
    },
    marks: [
      { n: 1, selector: '[role="tablist"]' },
      { n: 2, selector: 'input[aria-label="Search vehicles across all tabs"]' },
      { n: 3, selector: 'button:has-text("Replacement out")' },
      { n: 4, selector: 'button:has-text("Ready to return")' },
      { n: 5, selector: 'button:has-text("+ New vehicle")' },
      { n: 6, selector: '[role="group"][aria-label="View"]' },
      { n: 7, selector: `button[aria-label="Open details for ${FAKE.plates[40]}"]` },
    ],
  },
  {
    id: 'replacements-detail',
    kind: 'desktop',
    path: '/replacements',
    api: poolApi,
    prepare: async (page) => {
      await page.getByRole('button', { name: `Open details for ${FAKE.plates[44]}` }).click();
      await page.getByText('Replacement & rental').first().waitFor();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    },
    marks: [
      { n: 1, selector: 'button:has-text("Swap replacement")' },
      { n: 2, selector: `[aria-label="Move ${FAKE.plates[44]} to another tab"]` },
      { n: 3, selector: `[aria-label="Add ${FAKE.plates[44]} to the standby list"]` },
      { n: 4, selector: '[role="dialog"] :text-is("2nd replacement")' },
    ],
  },
  {
    id: 'replacements-available',
    kind: 'desktop',
    path: '/replacements?tab=available',
    api: registerApi,
    prepare: async (page) => {
      await page.getByRole('searchbox', { name: 'Search vehicles across all tabs' }).fill(FAKE.plates[50].slice(0, 7));
      await page.getByText('Found in').waitFor();
    },
    marks: [
      { n: 1, selector: '[role="tablist"]' },
      { n: 2, selector: 'input[aria-label="Search vehicles across all tabs"]' },
      { n: 3, selector: 'button:has-text("Standby Vehicle")' },
      { n: 4, selector: '[aria-label="Filter by status"]' },
      { n: 5, selector: '[aria-label="Filter by category"]' },
      { n: 6, selector: 'button:has-text("+ New vehicle")' },
    ],
  },
];
