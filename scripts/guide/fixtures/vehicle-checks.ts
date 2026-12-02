import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

const FIRST_ID = '6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60';
const BASELINE_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function uuid(i: number): string {
  return `7a1b2c3d-4e5f-4a6b-8c7d-${String(100000000000 + i).padStart(12, '0')}`;
}

type RowSeed = { role: 'CHECK_IN' | 'CHECK_OUT' | 'CHECKLIST'; minor: number; major: number; pre: number; fuel: number | null; km: number | null; sent: boolean };

const SEEDS: RowSeed[] = [
  { role: 'CHECK_IN', minor: 2, major: 1, pre: 3, fuel: 2, km: 412, sent: true },
  { role: 'CHECK_OUT', minor: 0, major: 0, pre: 1, fuel: null, km: null, sent: true },
  { role: 'CHECK_IN', minor: 0, major: 0, pre: 2, fuel: 0, km: 186, sent: true },
  { role: 'CHECKLIST', minor: 0, major: 0, pre: 0, fuel: null, km: null, sent: false },
  { role: 'CHECK_IN', minor: 1, major: 0, pre: 0, fuel: 1, km: 520, sent: false },
  { role: 'CHECK_OUT', minor: 0, major: 0, pre: 4, fuel: null, km: null, sent: true },
  { role: 'CHECK_IN', minor: 3, major: 0, pre: 1, fuel: 3, km: 1260, sent: true },
  { role: 'CHECK_OUT', minor: 0, major: 0, pre: 0, fuel: null, km: null, sent: true },
];

const rows = SEEDS.map((s, i) => ({
  conditionId: i === 0 ? FIRST_ID : i === 1 ? BASELINE_ID : uuid(i),
  voucherId: 40 + i,
  voucherType: 'rental-st-commercial',
  sectionKey: s.role === 'CHECK_OUT' ? 'open' : 'close',
  role: s.role,
  plate: FAKE.plates[i * 2],
  agreementNo: s.role === 'CHECKLIST' ? null : `AGR-26-${String(412 + i * 7).padStart(4, '0')}`,
  capturedAt: fakeDate(-i, `${9 + (i % 6)}:${10 + i * 4}`),
  inspector: FAKE.people[(i + 3) % FAKE.people.length],
  locked: true,
  newMarks: { minor: s.minor, major: s.major },
  preExisting: s.pre,
  resolved: 0,
  fuelShortfallEighths: s.fuel,
  kmDriven: s.km,
  sentAt: s.sent ? fakeDate(-i, '17:30') : null,
}));

const detail = {
  condition: {
    id: FIRST_ID, voucherId: 40, sectionKey: 'close', role: 'CHECK_IN', vehicleNumber: FAKE.plates[0], agreementNo: 'AGR-26-0412',
    diagramType: 'VAN', cleanliness: 'ACCEPTABLE', remarks: 'Returned with sand in the cargo area.',
    gps: { status: 'OK', lat: 1.3521, lng: 103.8198, accuracyM: 12 }, inspectorName: FAKE.people[3],
    capturedAt: fakeDate(0, '09:10'), lockedAt: fakeDate(0, '09:20'),
    odometerKm: 51412, energy: 'FUEL', fuelEighths: 4, batteryPct: null,
  },
  marks: [
    { id: 'm1', view: 'LEFT', x: 0.42, y: 0.6, zone: 'Cab door', damageType: 'SCRATCH', severity: 'MINOR', note: '', status: 'PRE_EXISTING' },
    { id: 'm2', view: 'LEFT', x: 0.7, y: 0.45, zone: 'Cargo panel', damageType: 'DENT', severity: 'MAJOR', note: 'Fist-sized dent', status: 'NEW' },
    { id: 'm3', view: 'LEFT', x: 0.2, y: 0.72, zone: 'Front wheel arch', damageType: 'CHIP', severity: 'MINOR', note: '', status: 'NEW' },
  ],
  photos: [],
  readings: { odometerKm: 51412, energy: 'FUEL', fuelEighths: 4, batteryPct: null },
  baseline: { id: BASELINE_ID, role: 'CHECK_OUT', lockedAt: fakeDate(-7, '09:20'), odometerKm: 51000, energy: 'FUEL', fuelEighths: 6, batteryPct: null },
  compare: { newMarks: { minor: 1, major: 1 }, preExisting: 1, resolved: 0, kmDriven: 412, odometerWentBackwards: false, fuelShortfallEighths: 2, evDropPct: null },
  voucher: {
    id: 40, voucherNo: 'VF-000040', voucherType: 'rental-st-commercial', status: 'SIGNED',
    signatures: [
      { slotKey: 'close-hirer', name: FAKE.people[4], signedAt: fakeDate(0, '09:25') },
      { slotKey: 'close-ccr', name: FAKE.people[3], signedAt: fakeDate(0, '09:26') },
    ],
    pdfUrl: null,
    sentAt: fakeDate(0, '17:30'), sentTo: 'ops@example.test',
  },
};

const api = [
  { match: '/api/vehicle-checks', method: 'GET', body: { success: true, data: { rows, total: 126, page: 1, pageSize: 50 } } },
  { match: new RegExp(`^/api/vehicle-checks/${FIRST_ID}`), method: 'GET', body: { success: true, data: detail } },
];

export const scenes: Scene[] = [
  {
    id: 'vehicle-checks-list',
    kind: 'desktop',
    path: '/vehicle-checks',
    api,
    prepare: async (page) => {
      await page.getByRole('table').first().waitFor();
    },
    marks: [
      { n: 1, selector: 'input[name="plate"]' },
      { n: 2, selector: '[role="group"][aria-label="Check type"]' },
      { n: 3, selector: 'input[role="switch"]' },
      { n: 4, selector: 'button[type="submit"]:has-text("Search")' },
      { n: 5, selector: 'tbody tr:first-child td:nth-child(6)' },
      { n: 6, selector: 'tbody tr:first-child td:nth-child(8)' },
    ],
  },
  {
    id: 'vehicle-checks-detail',
    kind: 'desktop',
    path: `/vehicle-checks?id=${FIRST_ID}`,
    api,
    prepare: async (page) => {
      await page.getByText('Fist-sized dent').first().waitFor();
    },
    marks: [
      { n: 1, selector: 'text=Locked' },
      { n: 2, selector: '[role="tablist"][aria-label="Diagram view"]' },
      { n: 3, selector: 'section[aria-label="Damage"] table' },
      { n: 4, selector: 'h3:text-is("Readings")' },
    ],
  },
];
