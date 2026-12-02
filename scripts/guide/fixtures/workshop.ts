import type { ApiRoute, Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

interface Seed {
  i: number;
  ws: number;
  type: string;
  status: string;
  daysIn: number;
  ready?: number | null;
  next?: string | null;
  quote?: { amount: number; status: string } | null;
  cce: string;
}

const SEEDS: Seed[] = [
  { i: 0, ws: 0, type: 'SERVICING', status: 'ONGOING', daysIn: 2, ready: 1, cce: 'Aiden', quote: { amount: 420, status: 'APPROVED' } },
  { i: 1, ws: 1, type: 'ACCIDENT_REPAIR', status: 'ADDITIONAL_QUOTE', daysIn: 9, ready: -1, next: 'Wheel alignment', cce: 'Brenda', quote: { amount: 3180, status: 'PENDING' } },
  { i: 2, ws: 2, type: 'GENERAL_REPAIR', status: 'PENDING', daysIn: 4, ready: 3, cce: 'Calvin', quote: { amount: 760, status: 'PENDING' } },
  { i: 3, ws: 0, type: 'SERVICING', status: 'CHECK_IN', daysIn: 0, cce: 'Daphne' },
  { i: 4, ws: 3, type: 'BODY_WORK', status: 'ONGOING', daysIn: 6, ready: 2, cce: 'Ethan', quote: { amount: 1240, status: 'APPROVED' } },
  { i: 5, ws: 1, type: 'LTA_INSPECTION', status: 'ONGOING', daysIn: 1, ready: 0, cce: 'Fiona' },
  { i: 6, ws: 4, type: 'SERVICING', status: 'PENDING', daysIn: 3, ready: 4, next: 'Tyre change', cce: 'Gareth', quote: { amount: 380, status: 'APPROVED' } },
  { i: 7, ws: 2, type: 'GENERAL_REPAIR', status: 'ONGOING', daysIn: 5, ready: 1, cce: 'Hannah', quote: { amount: 910, status: 'APPROVED' } },
  { i: 8, ws: 5, type: 'ACCIDENT_REPAIR', status: 'ONGOING', daysIn: 12, ready: -2, cce: 'Isaac', quote: { amount: 4650, status: 'APPROVED' } },
];

function jobs() {
  return SEEDS.map((s) => ({
    id: `ws-${s.i + 1}`,
    vehicleId: `veh-${s.i}`,
    workshopName: FAKE.workshops[s.ws],
    workOrderNumber: null,
    repairType: s.type,
    status: s.status,
    mileageIn: 48200 + s.i * 3150,
    quotationAmount: s.quote?.amount ?? null,
    quotationStatus: s.quote?.status ?? null,
    estimatedReadyAt: s.ready == null ? null : fakeDate(s.ready, '17:00'),
    nextWorkshopJob: s.next ?? null,
    checkedInAt: fakeDate(-s.daysIn, '09:00'),
    completedAt: null,
    notes: s.i === 1 ? 'Rear bumper and boot lid. Waiting on insurer approval for extra parts.' : null,
    daysInWorkshop: s.daysIn,
    vehicle: { vehicleNumber: FAKE.plates[s.i + 10], model: FAKE.models[s.i], vehicleType: null, cceOwner: s.cce },
    createdBy: { fullName: FAKE.people[s.i] },
  }));
}

const api: ApiRoute[] = [
  { match: '/api/workshop', method: 'GET', body: () => ({ success: true, data: jobs(), meta: { total: SEEDS.length } }) },
  { match: '/api/workshop/summary', body: { success: true, data: {
    byStatus: [{ status: 'CHECK_IN', count: 1 }, { status: 'PENDING', count: 2 }, { status: 'ONGOING', count: 5 }, { status: 'ADDITIONAL_QUOTE', count: 1 }, { status: 'COMPLETED', count: 14 }],
    byWorkshop: [
      { workshopName: FAKE.workshops[0], active: 2, avgDays: 1 },
      { workshopName: FAKE.workshops[1], active: 2, avgDays: 5 },
      { workshopName: FAKE.workshops[2], active: 2, avgDays: 4 },
      { workshopName: FAKE.workshops[5], active: 1, avgDays: 12 },
    ],
    readySoon: [
      { id: 'ws-9', vehicleNumber: FAKE.plates[18], workshopName: FAKE.workshops[5], estimatedReadyAt: fakeDate(-2, '17:00') },
      { id: 'ws-2', vehicleNumber: FAKE.plates[11], workshopName: FAKE.workshops[1], estimatedReadyAt: fakeDate(-1, '17:00') },
      { id: 'ws-6', vehicleNumber: FAKE.plates[15], workshopName: FAKE.workshops[1], estimatedReadyAt: fakeDate(0, '17:00') },
    ],
  } } },
  { match: '/api/workshop/ws-2/quotations', body: { success: true, data: [{
    id: 71, quotationRef: 'Q-000071', status: 'PENDING', revision: null, subtotal: 2917.43, taxAmount: 262.57, totalAmount: 3180,
    rejectionReason: null, rejectedBy: null, assignedApprover: 1, approvedAt: null, createdAt: fakeDate(-1, '11:00'), notes: null,
    items: [
      { id: 'qi-1', description: 'Rear bumper replacement', quantity: 1, unitPrice: 1650, totalPrice: 1650 },
      { id: 'qi-2', description: 'Boot lid respray', quantity: 1, unitPrice: 880, totalPrice: 880 },
      { id: 'qi-3', description: 'Rear sensor set', quantity: 1, unitPrice: 387.43, totalPrice: 387.43 },
    ],
  }] } },
  { match: '/api/settings/quotation-approvers', body: { success: true, data: [{ id: 1, userId: 1, name: 'Guide Demo', email: 'guide@example.test' }] } },
  { match: /\/api\/fleet\/.*\/workshop-history/, body: { success: true, data: [
    { id: 'wh-1', workshopName: FAKE.workshops[1], repairType: 'ACCIDENT_REPAIR', status: 'ADDITIONAL_QUOTE', checkedInAt: fakeDate(-9, '09:00'), completedAt: null, mileageIn: 51350, mergedCount: 0 },
    { id: 'wh-2', workshopName: FAKE.workshops[0], repairType: 'SERVICING', status: 'COMPLETED', checkedInAt: fakeDate(-120, '09:00'), completedAt: fakeDate(-118, '16:00'), mileageIn: 40120, mergedCount: 0 },
  ] } },
];

export const scenes: Scene[] = [
  {
    id: 'workshop-list',
    kind: 'desktop',
    path: '/workshop',
    api,
    prepare: async (page) => {
      await page.getByRole('button', { name: '+ Check in vehicle' }).waitFor();
      await page.locator('details > summary').first().click();
      await page.getByText('Overdue & due soon').waitFor();
    },
    marks: [
      { n: 1, selector: 'button:has-text("+ Check in vehicle")' },
      { n: 2, selector: 'details > summary' },
      { n: 3, selector: 'input[aria-label="Search workshop jobs"]' },
      { n: 4, selector: '[role="group"][aria-label="Group jobs by"]' },
      { n: 5, selector: 'tbody tr:first-child button:has-text("Send update")' },
    ],
  },
  {
    id: 'workshop-job',
    kind: 'desktop',
    path: '/workshop',
    api,
    prepare: async (page) => {
      await page.getByRole('button', { name: '+ Check in vehicle' }).waitFor();
      await page.locator(`button[title="Open job details for ${FAKE.plates[11]}"]`).first().click();
      await page.getByText('Q-000071').first().waitFor();
    },
    marks: [
      { n: 1, selector: '[aria-label^="Workshop job"] button:has-text("Send update")' },
      { n: 2, selector: '[aria-label^="Workshop job"] >> text=Plan' },
      { n: 3, selector: '[aria-label^="Workshop job"] >> text=Quotations' },
      { n: 4, selector: '[aria-label^="Workshop job"] >> text=Workshop history' },
    ],
  },
];
