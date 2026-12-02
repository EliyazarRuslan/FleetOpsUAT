import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

const SERVICING = ['4.Overdue', '1.Not Due', '2.Due Soon', '1.Not Due', '3.Servicing Due', '1.Not Due', '1.Not Due', '2.Due Soon', '1.Not Due', '4.Overdue'];
const TYPES = ['PV', 'CV', 'PV', 'PV', 'CV', 'PV', 'CV', 'PV', 'PV', 'CV'];
const CCE_CODES = ['AIDEN', 'BRENDA', 'CALVIN', 'DAPHNE', 'ETHAN', 'FIONA', 'AIDEN', 'BRENDA', 'CALVIN', 'DAPHNE'];

function vehicle(i: number) {
  return {
    id: `fl-${i}`,
    vehicleNumber: FAKE.plates[i],
    customerName: FAKE.companies[i % FAKE.companies.length],
    model: FAKE.models[i % FAKE.models.length],
    cceOwner: CCE_CODES[i],
    backupCce: i % 3 === 0 ? CCE_CODES[(i + 2) % 6] : null,
    salesman: i % 2 === 0 ? FAKE.people[(i + 5) % FAKE.people.length] : null,
    workshop: i % 4 === 0 ? FAKE.workshops[i % FAKE.workshops.length] : null,
    accidentTo: null,
    towingVendor: i % 4 === 0 ? `${FAKE.workshops[3]} Towing` : null,
    towPhone: i % 4 === 0 ? '6000 0000' : null,
    vehicleType: TYPES[i],
    regDate: fakeDate(-900 - i * 20).slice(0, 10),
    contractStartDate: fakeDate(-700 - i * 15).slice(0, 10),
    contractEndDate: fakeDate(300 + i * 25).slice(0, 10),
    avpDueDate: fakeDate(60 + i * 9).slice(0, 10),
    ltaOpenDate: fakeDate(20 + i * 7).slice(0, 10),
    ltaDueDate: fakeDate(40 + i * 7).slice(0, 10),
    servicingIntervalMonths: 6,
    servicingIntervalKm: 10000,
    avpDaysToDue: 60 + i * 9,
    ltaDaysToDue: 40 + i * 7,
    ltaArranged: null,
    servicingDaysToDue: SERVICING[i].startsWith('4') ? -34 : SERVICING[i].startsWith('3') ? 4 : 52 + i,
    servicingOverdue: SERVICING[i],
    servicingCannotMiss: null,
    dpsFmp: null,
    noReplClause: null,
    lastServicingDate: fakeDate(-140 - i * 6).slice(0, 10),
    lastServicingMileage: String(41000 + i * 3150),
    nextServicingDate: fakeDate(40 + i * 6).slice(0, 10),
    nextServicingMileage: String(51000 + i * 3150),
    servicingAppBooked: i % 3 === 1 ? fakeDate(6 + i).slice(0, 10) : null,
    lastServicingSource: i === 0 ? 'MANUAL' : 'SHEET',
    lastServicingEditedAt: i === 0 ? fakeDate(-3, '14:20') : null,
    lastServicingEditedBy: i === 0 ? 'AIDEN' : null,
    lastServicingEditReason: i === 0 ? 'Workshop invoice shows a later service date.' : null,
    vehicleRecall: null,
    vepInstall: null,
    picContract: null,
    coeEnd: fakeDate(900 + i * 10).slice(0, 10),
    accidentRepair: null,
    withCarTrack: i % 2 === 0 ? 'Yes' : null,
    warrantyRemarks: i === 0 ? 'Warranty runs to 2028 or 150,000 km.' : null,
    remarks1: null,
    remarks2: null,
    userRemarks: i === 0 ? 'Driver prefers morning pick-ups.' : null,
    keysTotal: 2,
    keysHanded: i % 3 === 0 ? 1 : 2,
    datePassKey: null,
    dateReturnKey: null,
    keyRemarks: null,
    keysMissing: false,
    obuInstallBy: null,
    obuNumber: null,
    fuelType: i % 5 === 3 ? 'Hybrid' : 'Petrol',
    workWeek: null,
    typeOfVehicle: TYPES[i],
    ageOfVehicle: 2 + (i % 4) * 0.6,
    transportCharges: null,
    servicingDueMonth: 'Jan',
    servicingDueYear: '2027',
  };
}

const ROWS = Array.from({ length: 10 }, (_, i) => vehicle(i));

const listApi = [
  { match: '/api/fleet', method: 'GET', body: { success: true, data: ROWS, meta: { total: 384, page: 1, limit: 50, totalPages: 8 } } },
  {
    match: '/api/fleet/facets',
    body: {
      success: true,
      data: {
        types: [{ value: 'PV', label: 'PV', count: 251 }, { value: 'CV', label: 'CV', count: 133 }],
        servicing: [
          { value: '4.Overdue', count: 12 }, { value: '3.Servicing Due', count: 18 },
          { value: '2.Due Soon', count: 41 }, { value: '1.Not Due', count: 313 },
        ],
        cces: CCE_CODES.slice(0, 6).filter((c, i, a) => a.indexOf(c) === i).map((c, i) => ({ value: c, count: 60 - i * 4 })),
      },
    },
  },
  {
    match: '/api/fleet/tab-counts',
    body: {
      success: true,
      data: { 'lta-inspection': 7, vep: 0, obu: 22, 'car-track': 31, avp: 5, recalls: 3, 'cce-assignment': 0, 'fmp-servicing': 64 },
    },
  },
  {
    match: '/api/settings/cce-users',
    body: {
      success: true,
      data: [
        { fullName: 'Aiden Tan', cce: 'AIDEN', email: 'aiden@example.test' },
        { fullName: 'Brenda Lim', cce: 'BRENDA', email: 'brenda@example.test' },
        { fullName: 'Calvin Ong', cce: 'CALVIN', email: 'calvin@example.test' },
        { fullName: 'Daphne Koh', cce: 'DAPHNE', email: 'daphne@example.test' },
        { fullName: 'Ethan Goh', cce: 'ETHAN', email: 'ethan@example.test' },
        { fullName: 'Fiona Chua', cce: 'FIONA', email: 'fiona@example.test' },
      ],
    },
  },
];

const dashboard = {
  success: true,
  data: {
    totalVehicles: 384,
    assignedVehicles: 331,
    idleVehicles: 53,
    kpis: {
      accidents: { total: 41, active: 6, recoverable: 3, nonClaimable: 1, avgDaysInWs: 14, longStay: 1 },
      lta: { total: 384, overdue: 4, dueSoon: 19, ok: 361 },
      servicing: { total: 384, notDue: 313, dueSoon: 41, servicingDue: 18, overdue: 12 },
      vep: { total: 40, needInstall: 6, completed: 34 },
      avp: { total: 90, overdue: 3, dueSoon: 11 },
      recalls: { total: 12, unbooked: 3 },
    },
    charts: {
      statusDistribution: [
        { name: 'AVAILABLE', value: 38 }, { name: 'REPLACEMENT', value: 21 }, { name: 'WORKSHOP', value: 14 },
        { name: 'SHORT_TERM', value: 9 }, { name: 'RESERVED', value: 5 },
      ],
      topModels: FAKE.models.slice(0, 8).map((name, i) => ({ name, count: 52 - i * 5 })),
      replacementPool: [{ status: 'Replacement', count: 21, avgDaysOut: 12 }, { status: 'Short Term', count: 9, avgDaysOut: 6 }],
      cceWorkload: CCE_CODES.slice(0, 6).filter((c, i, a) => a.indexOf(c) === i).map((cce, i) => ({ cce, vehicles: 70 - i * 5, svcOverdue: 4 - (i % 3), svcCritical: i % 2 })),
    },
    worklists: {
      servicingOverdue: [0, 9, 4, 2].map((i, k) => ({ vehicleNumber: FAKE.plates[i], model: FAKE.models[i], cce: CCE_CODES[i], days: -34 - k * 9 })),
      recallsUnbooked: [3, 5, 7].map((i) => ({ vehicleNumber: FAKE.plates[i], model: FAKE.models[i], cce: CCE_CODES[i], recallDate: fakeDate(-20, '09:00') })),
      avpOverdue: [1, 6, 8].map((i, k) => ({ vehicleNumber: FAKE.plates[i], customer: FAKE.companies[i], cce: CCE_CODES[i], days: -5 - k * 11 })),
      ltaOverdue: [2, 4, 6, 8].map((i, k) => ({ vehicleNumber: FAKE.plates[i], model: FAKE.models[i], days: -3 - k * 4 })),
    },
  },
};

export const scenes: Scene[] = [
  {
    id: 'fleet-listing',
    kind: 'desktop',
    path: '/fleet?tab=cce-fleet-listing',
    api: listApi,
    prepare: async (page) => {
      await page.getByRole('table').first().waitFor();
    },
    marks: [
      { n: 1, selector: '[role="tablist"]' },
      { n: 2, selector: 'input[aria-label="Search vehicles"]' },
      { n: 3, selector: '[aria-label="Filter by servicing status"]' },
      { n: 4, selector: 'button:has-text("+ New vehicle")' },
      { n: 5, selector: 'tbody tr:first-child button:has-text("Dispatch")' },
      { n: 6, selector: `button[aria-label="Open details for ${FAKE.plates[1]}"]` },
    ],
  },
  {
    id: 'fleet-vehicle',
    kind: 'desktop',
    path: '/fleet?tab=cce-fleet-listing',
    api: listApi,
    prepare: async (page) => {
      await page.getByRole('button', { name: `Open details for ${FAKE.plates[0]}` }).click();
      await page.getByText('Last SVC').first().waitFor();
      await page.evaluate(() => {
        document.querySelectorAll('[role="dialog"] *').forEach((el) => {
          if (el.scrollHeight > el.clientHeight + 20 && getComputedStyle(el).overflowY !== 'visible') (el as HTMLElement).scrollTop = 0;
        });
      });
    },
    marks: [
      { n: 1, selector: '[role="dialog"] a:has-text("Vehicle history")' },
      { n: 2, selector: '[role="dialog"] :text-is("Operations")' },
      { n: 3, selector: 'button[aria-label="Edit last servicing"]' },
      { n: 4, selector: '[data-testid="last-servicing-provenance"]' },
    ],
  },
  {
    id: 'fleet-dashboard',
    kind: 'desktop',
    path: '/fleet?tab=overdue-summary',
    api: [...listApi, { match: '/api/fleet/dashboard', body: dashboard }],
    prepare: async (page) => {
      await page.getByText('Servicing overdue').first().waitFor();
    },
    marks: [
      { n: 1, selector: 'text=Fleet health' },
      { n: 2, selector: 'text=Action required' },
      { n: 3, selector: 'text=Servicing overdue' },
      { n: 4, selector: 'text=CCE workload and compliance' },
    ],
  },
];
