import type { Page } from 'playwright';
import type { ApiRoute, Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

type Pair = {
  workshop: string;
  scope: string;
  seq?: number;
  ccr?: string;
  ccrEmail?: string;
  completed?: boolean;
  unsuccessful?: boolean;
};

interface JobSeed {
  slot: string;
  scope: string;
  status?: string;
  time: string;
  repl?: number | null;
  decision?: 'NEEDED' | 'NONE' | null;
  pairs?: Pair[];
  carried?: number;
  ref?: number;
}


let serial = 0;
/** One fake board job in the shape GET /api/detailing returns. */
function job(i: number, seed: JobSeed) {
  serial += 1;
  const replPlate = seed.repl != null ? FAKE.plates[seed.repl] : null;
  return {
    id: `cc-${serial}`,
    sn: serial,
    jobType: null,
    pitstopOrderId: null,
    jobPic: FAKE.ccrs[i % 5],
    username: FAKE.people[i % FAKE.people.length],
    contactNumber: '9100 0000',
    vehicleNumber: FAKE.plates[i],
    vehicleModel: FAKE.models[i % FAKE.models.length],
    replacementVehicle: replPlate,
    replacementVehicleModel: replPlate ? FAKE.models[(i + 3) % FAKE.models.length] : null,
    replacementDecision: seed.decision ?? null,
    backToBack: null,
    company: FAKE.companies[i % FAKE.companies.length],
    address: '12 Harbour Road, Singapore 018900',
    jobTime: seed.time,
    jobScope: seed.scope,
    sendToWorkshop: seed.pairs?.[0]?.workshop ?? FAKE.workshops[i % FAKE.workshops.length],
    workshopScopes: seed.pairs ?? [],
    pickUpBy: null,
    retBy: null,
    remarks: null,
    vehReplRemarks: null,
    actionTaken: null,
    rplVehLocation: replPlate ? 'Basement 2, Bay 14' : null,
    userEmail: null,
    detailId: null,
    detailLink: null,
    jobTiming: null,
    jobCreationDate: fakeDate(-1),
    dateOfActualDetail: null,
    status: seed.status ?? 'PENDING',
    taskStatus: 'TO_DO',
    activeRunnerCount: 0,
    latestJobRef: `DJ-${String(4200 + (seed.ref ?? serial)).padStart(6, '0')}`,
    carriedCount: seed.carried ?? 0,
    photoUrls: [],
    laneRank: null,
  };
}

const ws = FAKE.workshops;

function board() {
  serial = 0;
  const slot0930 = [
    job(0, { slot: '0930', scope: 'Servicing', time: '09:30', decision: 'NEEDED', pairs: [{ workshop: ws[0], scope: 'Servicing' }], status: 'PENDING' }),
    job(1, { slot: '0930', scope: 'Servicing', time: '09:30', repl: 20, pairs: [
      { workshop: ws[1], scope: 'Servicing', seq: 1, ccr: 'Calvin', ccrEmail: 'calvin@example.test' },
      { workshop: ws[1], scope: 'Brake pad change', seq: 2 },
    ], status: 'IN_PROGRESS' }),
    job(2, { slot: '0930', scope: 'Detailing', time: '09:30', decision: 'NONE', pairs: [{ workshop: ws[2], scope: 'Detailing', seq: 1, ccr: 'Daphne', ccrEmail: 'daphne@example.test', completed: true }], status: 'IN_PROGRESS' }),
    job(3, { slot: '0930', scope: 'Tyre change', time: '09:45', decision: 'NONE', pairs: [{ workshop: ws[3], scope: 'Tyre change' }] }),
    job(4, { slot: '0930', scope: 'Air-con service', time: '09:45', repl: 21, pairs: [{ workshop: ws[4], scope: 'Air-con service', seq: 1, ccr: 'Ethan', ccrEmail: 'ethan@example.test' }], status: 'IN_PROGRESS' }),
    job(5, { slot: '0930', scope: 'Servicing', time: '09:30', decision: 'NONE', pairs: [{ workshop: ws[5], scope: 'Servicing' }], carried: 1 }),
    job(6, { slot: '0930', scope: 'Body repair', time: '09:30', decision: 'NONE', pairs: [{ workshop: ws[6], scope: 'Body repair' }] }),
  ];
  const slot1130 = [
    job(7, { slot: '1130', scope: 'Servicing', time: '11:30', decision: 'NONE', pairs: [{ workshop: ws[0], scope: 'Servicing' }] }),
    job(8, { slot: '1130', scope: 'Detailing', time: '11:30', repl: 22, pairs: [{ workshop: ws[7], scope: 'Detailing' }] }),
    job(9, { slot: '1130', scope: 'Brake pad change', time: '11:45', decision: 'NONE', pairs: [{ workshop: ws[8], scope: 'Brake pad change' }] }),
    job(10, { slot: '1130', scope: 'Servicing', time: '11:30', decision: 'NEEDED', pairs: [{ workshop: ws[1], scope: 'Servicing' }] }),
    job(11, { slot: '1130', scope: 'Tyre change', time: '11:30', decision: 'NONE', pairs: [{ workshop: ws[2], scope: 'Tyre change' }] }),
  ];
  const slot1330 = [
    job(12, { slot: '1330', scope: 'Servicing', time: '13:30', decision: 'NONE', pairs: [{ workshop: ws[3], scope: 'Servicing' }] }),
    job(13, { slot: '1330', scope: 'Air-con service', time: '13:30', decision: 'NONE', pairs: [{ workshop: ws[4], scope: 'Air-con service' }] }),
    job(14, { slot: '1330', scope: 'Detailing', time: '14:00', repl: 23, pairs: [{ workshop: ws[5], scope: 'Detailing' }] }),
  ];
  const openRental = [
    job(15, { slot: 'OPEN_RENTAL', scope: 'Servicing', time: '10:00', repl: 24, pairs: [{ workshop: ws[6], scope: 'Servicing', seq: 1, ccr: 'Fiona', ccrEmail: 'fiona@example.test' }], status: 'IN_PROGRESS' }),
  ];
  const returned = [
    { ...job(16, { slot: '0930', scope: 'Servicing', time: '09:30', status: 'READY_RETURN', repl: 25, pairs: [
      { workshop: ws[0], scope: 'Servicing', seq: 1, ccr: 'Brenda', completed: true },
      { workshop: ws[0], scope: 'Returning of Vehicle', seq: 2, ccr: 'Gareth', ccrEmail: 'gareth@example.test' },
    ] }), timeSlot: '0930', completedBy: 'Brenda', completedAt: fakeDate(0, '08:50'), readyReturnAt: fakeDate(-1, '16:10') },
    { ...job(17, { slot: '1130', scope: 'Body repair', time: '11:30', status: 'READY_RETURN', decision: 'NONE', pairs: [
      { workshop: ws[7], scope: 'Body repair', seq: 1, ccr: 'Hannah', completed: true },
      { workshop: ws[7], scope: 'Returning of Vehicle', seq: 2 },
    ] }), timeSlot: '1130', completedBy: 'Hannah', completedAt: fakeDate(0, '09:20'), readyReturnAt: fakeDate(-5, '15:00') },
    { ...job(18, { slot: '1330', scope: 'Detailing', time: '13:30', status: 'COMPLETED', decision: 'NONE', pairs: [
      { workshop: ws[8], scope: 'Detailing', seq: 1, ccr: 'Isaac', completed: true },
    ] }), timeSlot: '1330', completedBy: 'Isaac', completedAt: fakeDate(0, '09:40'), readyReturnAt: null },
  ];
  return {
    date: '2026-12-03',
    slots: { '0930': slot0930, '1130': slot1130, '1330': slot1330, OPEN_RENTAL: openRental, CLOSE_RENTAL: [], SAFEKEEPING: [], RETURNS: [], TEST_DRIVE: [], BREAKDOWN: [] },
    summary: { total: 26, picCount: 5, completed: 6, cancelled: 1 },
    slotBooked: { '0930': 7, '1130': 5, '1330': 3 },
    pics: FAKE.ccrs.slice(0, 5),
    returned,
    ghosts: [],
    cancelled: [{
      id: 'cc-cancelled-1', vehicleNumber: FAKE.plates[30], company: FAKE.companies[7], jobScope: 'Servicing', remarks: null,
      jobDate: fakeDate(0).slice(0, 10), timeSlot: '1130', cancelledBy: 'Aiden', cancelledByName: 'Aiden Tan',
      cancelledReason: 'Customer called off the appointment', jobPic: 'Aiden', cancelledAt: fakeDate(0, '08:10'),
    }],
  };
}

const WAIT_AGES = [0, 1, 2, 2, 4, 6, 9];
function waitlist() {
  return WAIT_AGES.map((age, i) => ({
    id: `wait-${i}`,
    jobDate: fakeDate(-age).slice(0, 10),
    jobPic: FAKE.ccrs[i % 5],
    vehicleNumber: FAKE.plates[34 + i],
    vehicleModel: FAKE.models[(i + 4) % FAKE.models.length],
    replacementVehicle: null,
    company: FAKE.companies[(i + 8) % FAKE.companies.length],
    jobScope: ['Servicing', 'Tyre change', 'Detailing', 'Body repair'][i % 4],
    status: 'PENDING',
    taskStatus: 'TO_DO',
    replRejected: i === 3,
    laneRank: null,
  }));
}

const earlyItem = (i: number, over: Record<string, unknown>) => ({
  jobId: `early-${i}`, jobRef: `DJ-${4310 + i}`, vehicleNumber: FAKE.plates[40 + i], company: FAKE.companies[10 + i],
  jobTime: '08:30', jobDate: '2026-12-03', state: 'SCHEDULED', source: 'AUTO', jobClosed: false, jobStatus: 'PENDING',
  taggable: true, retagBlockedReason: null, visitSeq: 1, ccrName: FAKE.ccrs[i], ccrEmail: null, mobileUserId: null,
  departedAt: null, departReportedAt: null, startedAt: null, departLabel: null, decidedBy: null, decidedAt: null, note: null,
  ...over,
});

const earlyList = {
  cutoff: '08:30',
  tagLimit: '09:15',
  amount: 25,
  items: [
    earlyItem(0, { state: 'ON_TIME', jobTime: '08:00', departedAt: fakeDate(0, '08:12'), departLabel: '18 min before 08:30', startedAt: fakeDate(0, '08:40') }),
    earlyItem(1, { state: 'LATE', jobTime: '08:45', departedAt: fakeDate(0, '08:47'), departLabel: '17 min late' }),
    earlyItem(2, { state: 'SCHEDULED', jobTime: '09:00' }),
  ],
};

const chains = { success: true, data: {} };

export const sharedApi: ApiRoute[] = [
  { match: '/api/detailing', method: 'GET', body: () => ({ success: true, data: board() }) },
  { match: '/api/detailing/waitlist', body: () => ({ success: true, data: waitlist() }) },
  { match: '/api/detailing/slots', body: { success: true, data: { '0930': 9, '1130': 9, '1330': 7 } } },
  { match: '/api/detailing/early-starts', body: (url: URL) => ({ success: true, data: url.searchParams.get('jobId') ? { ...earlyList, items: [] } : earlyList }) },
  { match: '/api/breakdowns', body: { success: true, data: [
    { id: 'bd-1', status: 'OPEN', summary: 'Flat battery', urgency: 'HIGH', assignedCce: 'Aiden', vehicle: { vehicleNumber: FAKE.plates[50], cceOwner: 'Aiden' } },
    { id: 'bd-2', status: 'OPEN', summary: 'Tyre puncture', urgency: 'NORMAL', assignedCce: 'Brenda', vehicle: { vehicleNumber: FAKE.plates[51], cceOwner: 'Brenda' } },
    { id: 'bd-3', status: 'OPEN', summary: 'Engine warning light', urgency: 'NORMAL', assignedCce: 'Calvin', vehicle: { vehicleNumber: FAKE.plates[52], cceOwner: 'Calvin' } },
  ] } },
  { match: '/api/fleet/replacements/chains', body: chains },
  { match: '/api/breakdown-roster/today', body: { success: true, data: { weekStart: '2026-11-30', main: null, standby2: null, standby3: null } } },
];

/** Scroll the dashboard's own scroller so `selector` sits near the top. */
export async function scrollMainTo(page: Page, selector: string, offset = 12): Promise<void> {
  await page.evaluate(
    ([sel, off]) => {
      const el = document.querySelector(sel as string);
      const main = el?.closest('main');
      if (!el || !main) return;
      const top = main.scrollTop + el.getBoundingClientRect().top - main.getBoundingClientRect().top - (off as number);
      main.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
    },
    [selector, offset],
  );
}

export const scenes: Scene[] = [
  {
    id: 'command-center-board',
    kind: 'desktop',
    path: '/command-center',
    api: sharedApi,
    prepare: async (page) => {
      await page.getByRole('heading', { name: 'Command Center' }).waitFor();
      await page.locator('.cc-tile', { hasText: 'Total jobs' }).waitFor();
    },
    marks: [
      { n: 1, selector: 'input[aria-label="Date"]' },
      { n: 2, selector: '.cc-tile:has-text("Ready to return")' },
      { n: 3, selector: '#early-jobs' },
      { n: 4, selector: 'input[aria-label^="Search jobs by"]' },
      { n: 5, selector: '[role="tablist"][aria-label="Planner view"]' },
    ],
  },
  {
    id: 'command-center-job',
    kind: 'desktop',
    path: '/command-center',
    api: sharedApi,
    prepare: async (page) => {
      await page.locator('.cc-tile', { hasText: 'Total jobs' }).waitFor();
      await page.locator('#slot-section-0930 table tbody tr').filter({ hasText: 'SGD1002B' }).first().locator('td:visible').nth(4).click();
      await page.locator('button[aria-label^="Reschedule job"]').first().waitFor();
      await scrollMainTo(page, '#slot-section-0930 tbody tr:first-child', 4);
    },
    marks: [
      { n: 1, selector: 'button[aria-label^="Reschedule job"]' },
      { n: 2, selector: '#slot-section-0930 tbody tr:first-child button:has-text("Assign")' },
      { n: 3, selector: 'button[aria-label^="Reassign workshop job 1"]' },
      { n: 4, selector: 'button[aria-label="Assign workshop job 2 to a CCR"]' },
      { n: 5, selector: 'button[aria-label="Send ready-to-return for workshop entry 1 to a CCR"]' },
      { n: 6, selector: 'label:has(input[aria-label="Mark workshop entry 1 failed"])' },
      { n: 7, selector: 'select[aria-label="Status for SGD1002B"], [aria-label="Status for SGD1002B"]' },
    ],
  },
  {
    id: 'command-center-waitlist',
    kind: 'desktop',
    path: '/command-center',
    api: sharedApi,
    prepare: async (page) => {
      await page.locator('.cc-tile', { hasText: 'Total jobs' }).waitFor();
      await page.locator('#backlog-wait-list').waitFor();
      await scrollMainTo(page, '#ready-return-vehicles', 8);
    },
    marks: [
      { n: 1, selector: '#ready-return-vehicles tbody tr:first-child button:has-text("Reopen")' },
      { n: 2, selector: '#ready-return-vehicles tbody tr:first-child span:has-text("Day")' },
      { n: 3, selector: '#backlog-wait-list [role="group"][aria-label="Filter by age"]' },
      { n: 4, selector: '#backlog-wait-list button:has-text("Promote")' },
    ],
  },
];
