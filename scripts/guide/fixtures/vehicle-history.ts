import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

const PLATE = FAKE.plates[0];

type EventSeed = {
  id: string;
  offset: number;
  time: string;
  type: string;
  title: string;
  actor?: string;
  detail?: string;
  link?: string;
  meta?: Record<string, string>;
  changes?: { field: string; from: string | null; to: string | null }[];
};

const SEEDS: EventSeed[] = [
  { id: 'e1', offset: -1, time: '15:40', type: 'job', title: 'Servicing completed', actor: 'Aiden', detail: 'Oil, filters and tyre rotation. Returned to the customer.', link: '/job-completed', meta: { workshop: FAKE.workshops[0], 'job scope': 'Servicing' } },
  { id: 'e2', offset: -3, time: '09:15', type: 'edit', title: 'Fleet record edited', actor: 'aiden@example.test', detail: 'Last servicing corrected.', changes: [{ field: 'Last servicing mileage', from: '38,200', to: '41,000' }, { field: 'Last servicing date', from: '2026-05-02', to: '2026-07-16' }] },
  { id: 'e3', offset: -9, time: '11:05', type: 'condition', title: 'Check-in recorded', actor: 'Daphne', detail: 'One new minor mark. Odometer 41,000 km.', link: '/vehicle-checks', meta: { 'new marks': '1 minor', fuel: '3/4' } },
  { id: 'e4', offset: -12, time: '14:30', type: 'replacement', title: `${FAKE.plates[44]} covered this vehicle`, actor: 'BRENDA', detail: 'Replacement out for 9 days while the car was in the workshop.' },
  { id: 'e5', offset: -21, time: '08:50', type: 'workshop', title: `Checked in at ${FAKE.workshops[1]}`, actor: 'Calvin', detail: 'Brake noise reported by the driver.' },
  { id: 'e6', offset: -22, time: '19:20', type: 'breakdown', title: 'Breakdown on the road', actor: 'Ethan', detail: 'Towed to the workshop. Customer given a replacement.', link: '/recoveries', meta: { type: 'Breakdown', location: 'Eastside Auto Works' } },
  { id: 'e7', offset: -40, time: '10:10', type: 'wash', title: 'Vehicle washed', actor: 'Fiona' },
  { id: 'e8', offset: -58, time: '13:00', type: 'inspection', title: 'Pre-delivery inspection passed', actor: 'Gareth' },
  { id: 'e9', offset: -75, time: '09:00', type: 'lta', title: 'LTA inspection passed', detail: 'Next inspection due in 40 days.' },
  { id: 'e10', offset: -118, time: '16:45', type: 'rental', title: 'Rental closed', actor: 'Hannah', detail: 'Returned by the customer on time.' },
  { id: 'e11', offset: -130, time: '10:25', type: 'job', title: 'Detailing completed', actor: 'Isaac' },
  { id: 'e12', offset: -150, time: '09:40', type: 'job', title: 'Servicing completed', actor: 'Jolene', detail: 'Routine service at 32,000 km.' },
];

const events = SEEDS.map((e) => ({
  id: e.id,
  at: fakeDate(e.offset, e.time),
  type: e.type,
  title: e.title,
  actor: e.actor,
  detail: e.detail,
  link: e.link,
  meta: e.meta,
  changes: e.changes,
}));

const counts = {
  job: 31, breakdown: 4, workshop: 9, accident: 0, rental: 6, replacement: 5,
  wash: 12, inspection: 3, lta: 4, edit: 18, condition: 11,
};

const api = [
  { match: '/api/vehicle-history/summary', body: { success: true, data: { vehicle: { vehicleNumber: PLATE, model: FAKE.models[0], company: FAKE.companies[0], cceOwner: 'Aiden Tan', status: 'ASSIGNED' }, counts, firstEventAt: fakeDate(-640), totalEvents: 103 } } },
  { match: '/api/vehicle-history', method: 'GET', body: { success: true, data: { events, nextBefore: fakeDate(-151) } } },
  { match: '/api/vehicle-history/suggest', body: { success: true, data: [{ vehicleNumber: PLATE, model: FAKE.models[0] }] } },
  {
    match: '/api/settings/cce-users',
    body: { success: true, data: [{ fullName: 'Aiden Tan', cce: 'AIDEN', email: 'aiden@example.test' }, { fullName: 'Brenda Lim', cce: 'BRENDA', email: 'brenda@example.test' }] },
  },
];

export const scenes: Scene[] = [
  {
    id: 'vehicle-history-timeline',
    kind: 'desktop',
    path: `/vehicle-history?vehicle=${PLATE}`,
    api,
    prepare: async (page) => {
      await page.getByText('Servicing completed').first().waitFor();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    },
    marks: [
      { n: 1, selector: 'section[aria-label="Search a vehicle"] input' },
      { n: 2, selector: `h2:has-text("${PLATE}")` },
      { n: 3, selector: '[role="group"][aria-label="Event type filters"]' },
      { n: 4, selector: 'span:text-is("Range")' },
    ],
  },
  {
    id: 'vehicle-history-event',
    kind: 'desktop',
    path: `/vehicle-history?vehicle=${PLATE}`,
    api,
    prepare: async (page) => {
      await page.getByText('Fleet record edited').first().waitFor();
      await page.getByRole('button', { name: /Fleet record edited/ }).click();
      await page.getByText('Changes').first().waitFor();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    },
    marks: [
      { n: 1, selector: 'button:has-text("Export")' },
      { n: 2, selector: 'button:has-text("Show details")' },
      { n: 3, selector: ':text-is("Changes")' },
      { n: 4, selector: 'a:has-text("Open source")' },
    ],
  },
];
