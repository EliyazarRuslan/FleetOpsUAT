import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

const SLOTS = ['0930', '1130', '1430', '1630'];
const SCOPES = ['Servicing', 'Detailing', 'Tyre change', 'Servicing', 'Body repair', 'Detailing', 'Servicing', 'Detailing'];

function fakeRows() {
  return Array.from({ length: 9 }, (_, i) => ({
    id: `fake-done-${i}`,
    jobDate: fakeDate(-(i % 4) - 1).slice(0, 10),
    timeSlot: SLOTS[i % 4],
    vehicleNumber: FAKE.plates[i],
    vehicleModel: FAKE.models[(i * 2) % FAKE.models.length],
    company: FAKE.companies[i % FAKE.companies.length],
    jobPic: FAKE.people[(i + 3) % FAKE.people.length],
    jobScope: SCOPES[i % SCOPES.length],
    pickUpBy: FAKE.ccrs[i % FAKE.ccrs.length],
    detailId: `D-${20450 + i}`,
    taskStatus: 'COMPLETED',
    runnerStatus: 'COMPLETED',
    completedAt: fakeDate(-(i % 4) - 1, `${15 + (i % 3)}:${10 + i}`),
    submissionId: 100 + i,
    tripAllowanceTotal: [12, 25, 12, 40, 12, 25, 12, 12, 25][i],
    claimApprovalStatus: ['APPROVED', 'PENDING', 'APPROVED', 'APPROVED', 'PENDING', 'APPROVED', 'APPROVED', 'PENDING', 'APPROVED'][i],
    source: i === 5 ? 'RECOVERY' : 'DETAILING',
    reopenStatus: i === 2 ? 'PENDING' : null,
    reopenRequestedBy: i === 2 ? FAKE.ccrs[2] : null,
  }));
}

const DETAIL = {
  success: true,
  data: {
    source: 'DETAILING',
    completedAt: fakeDate(-1, '16:12'),
    completedBy: FAKE.ccrs[0],
    runnerName: FAKE.ccrs[0],
    job: {
      id: 'fake-done-0',
      vehicleNumber: FAKE.plates[0],
      vehicleModel: FAKE.models[0],
      company: FAKE.companies[0],
      username: FAKE.people[0],
      contactNumber: '+65 6555 0101',
      userEmail: null,
      address: '10 Fakeville Road, Singapore 000010',
      jobPic: FAKE.people[3],
      jobScope: 'Servicing',
      jobType: 'Servicing',
      timeSlot: '0930',
      jobDate: fakeDate(-1).slice(0, 10),
      jobTime: '09:30',
      dateOfActualDetail: null,
      detailId: 'D-20450',
      remarks: 'Customer asked for tyre pressure check.',
      actionTaken: 'Serviced and returned to customer.',
      status: 'COMPLETED',
      runnerStatus: 'COMPLETED',
      taskStatus: 'COMPLETED',
      pickUpBy: FAKE.ccrs[0],
    },
    submission: {
      ccrEmail: 'aiden@example.test',
      numDetails: 3,
      majorClaimTier: 'Tier 1',
      majorClaimAmount: 12,
      tripAllowanceTotal: 12,
      approvalStatus: 'APPROVED',
      submittedAt: fakeDate(-1, '16:20'),
      approvedByName: FAKE.people[1],
      approvedByEmail: null,
    },
    report: { vepNumber: null, replacementVepNumber: null, fuelType: 'Petrol', replacementFuelType: null, replacementVehicle: null, expenses: [] },
    events: [
      { type: 'VERIFIED', status: null, remarks: null, runnerName: FAKE.ccrs[0], createdAt: fakeDate(-1, '09:05') },
      { type: 'MOBILE_COMPLETED', status: 'COMPLETED', remarks: null, runnerName: FAKE.ccrs[0], createdAt: fakeDate(-1, '16:12') },
    ],
    attachments: { urls: [], captions: {} },
  },
};

export const scenes: Scene[] = [
  {
    id: 'job-completed-list',
    kind: 'desktop',
    path: '/job-completed',
    api: [
      { match: '/api/detailing/completed', body: { success: true, data: fakeRows(), pagination: { total: 126, page: 1 } } },
    ],
    marks: [
      { n: 1, selector: '#job-completed-search' },
      { n: 2, selector: '#job-completed-from' },
      { n: 3, selector: 'a:has-text("Export"), button:has-text("Export")' },
      { n: 4, selector: 'span:has-text("Reopen requested")' },
      { n: 5, selector: 'button[aria-label^="Reopen job"]' },
    ],
  },
  {
    id: 'job-completed-detail',
    kind: 'desktop',
    path: '/job-completed',
    api: [
      { match: '/api/detailing/completed', body: { success: true, data: fakeRows(), pagination: { total: 126, page: 1 } } },
      { match: /^\/api\/detailing\/completed\/fake-done-0/, body: DETAIL },
    ],
    prepare: async (page) => {
      await page.locator(`tr:has-text("${FAKE.plates[0]}")`).first().click();
      await page.getByText('Completed by').waitFor();
    },
    marks: [
      { n: 1, selector: 'section[aria-label="Completion"]' },
      { n: 2, selector: 'text=Customer name' },
      { n: 3, selector: 'h3:has-text("Photos"), h2:has-text("Photos")' },
    ],
  },
];
