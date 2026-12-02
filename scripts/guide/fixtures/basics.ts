import type { Scene } from '../scene';
import { FAKE } from './fake';

const STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'PENDING', 'WORKSHOP', 'PENDING'];
const SCOPES = ['Servicing', 'Detailing', 'Tyre change', 'Servicing', 'Body repair', 'Detailing'];

/** Six fake jobs spread over two time slots. */
function fakeJobs(offset: number) {
  return STATUSES.map((status, i) => ({
    id: `fake-${offset + i}`,
    sn: i + 1,
    jobType: null,
    jobPic: FAKE.ccrs[(offset + i) % FAKE.ccrs.length],
    username: FAKE.people[(offset + i) % FAKE.people.length],
    vehicleNumber: FAKE.plates[offset + i],
    vehicleModel: FAKE.models[(offset + i) % FAKE.models.length],
    replacementVehicle: null,
    replacementVehicleModel: null,
    company: FAKE.companies[(offset + i) % FAKE.companies.length],
    jobTime: `${9 + i}:30`,
    jobScope: SCOPES[i],
    status,
    workshopScopes: [],
    remarks: null,
  }));
}


/** Proof scene: dashboard landing with the sidebar visible and the account menu open. */
export const scenes: Scene[] = [
  {
    id: 'basics-landing',
    kind: 'desktop',
    path: '/command-center',
    api: [
      {
        match: '/api/detailing',
        body: { success: true, data: { date: '2026-12-03', slots: { '0930': fakeJobs(0), '1130': fakeJobs(6).slice(0, 4) }, summary: { total: 10, picCount: 8, completed: 2, cancelled: 0 }, slotBooked: { '0930': 6, '1130': 4 }, pics: [], returned: [], ghosts: [], cancelled: [] } },
      },
    ],
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Account menu' }).click();
      await page.getByRole('menuitem', { name: 'User Guide' }).waitFor();
    },
    marks: [
      { n: 1, selector: 'aside nav, nav[aria-label="Main navigation"]' },
      { n: 2, selector: 'input[aria-label="Search pages and records"]' },
      { n: 3, selector: '[role="menuitem"]:has-text("User Guide")' },
    ],
  },
];
