import type { ApiRoute, Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

interface CaseSeed {
  i: number;
  summary: string;
  location: string;
  incident: 'BREAKDOWN' | 'ACCIDENT';
  urgency: 'URGENT' | 'NON_URGENT';
  tow?: boolean;
  holder?: string | null;
  recovery?: 'ONSITE' | 'RECOVERED' | null;
  minutes: number;
  withJob?: boolean;
}

const SEEDS: CaseSeed[] = [
  { i: 0, summary: 'Flat battery, will not start', location: 'Block 21 Tampines Street 81', incident: 'BREAKDOWN', urgency: 'URGENT', holder: null, minutes: 95, withJob: true },
  { i: 1, summary: 'Rear tyre puncture on expressway', location: 'PIE towards Changi, after Kallang exit', incident: 'BREAKDOWN', urgency: 'URGENT', tow: true, holder: 'Gareth', recovery: 'ONSITE', minutes: 48 },
  { i: 2, summary: 'Engine warning light on', location: 'Jurong Port Road', incident: 'BREAKDOWN', urgency: 'NON_URGENT', holder: 'Hannah', minutes: 130 },
  { i: 3, summary: 'Side-swiped in car park', location: 'Harbourline Building, basement 3', incident: 'ACCIDENT', urgency: 'NON_URGENT', tow: false, holder: null, minutes: 25 },
  { i: 4, summary: 'Coolant leak, steam from bonnet', location: 'Woodlands Avenue 12', incident: 'BREAKDOWN', urgency: 'URGENT', tow: true, holder: 'Isaac', minutes: 210 },
  { i: 5, summary: 'Air-con not cooling', location: 'Changi Business Park', incident: 'BREAKDOWN', urgency: 'NON_URGENT', holder: 'Jolene', recovery: 'RECOVERED', minutes: 300 },
  { i: 6, summary: 'Key fob not detected', location: 'Punggol Central', incident: 'BREAKDOWN', urgency: 'NON_URGENT', holder: null, minutes: 15 },
];

function sourceJob(n: number) {
  return {
    id: 'rc-job-1', detailId: null, jobType: 'BREAKDOWN', vehicleNumber: FAKE.plates[n], vehicleModel: FAKE.models[n],
    address: SEEDS[0].location, customerName: FAKE.people[4], contactNumber: '9100 0000', company: FAKE.companies[n],
    jobPic: 'Gareth', jobTime: '10:15', replacementDecision: null, replacementVehicle: null, replacementVehicleModel: null,
    remarks: null, workshopScopes: null, status: 'PENDING',
  };
}

function cases() {
  return SEEDS.map((s) => ({
    id: `rc-${s.i + 1}`,
    vehicleId: `veh-${s.i}`,
    status: 'OPEN',
    severity: s.urgency === 'URGENT' ? 'HIGH' : 'MEDIUM',
    urgency: s.urgency,
    summary: s.summary,
    location: s.location,
    towRequired: Boolean(s.tow),
    workshopName: s.tow ? FAKE.workshops[s.i] : null,
    recoveryTeam: null,
    towVendor: null,
    onsiteVendor: null,
    recoveryStatus: s.recovery ?? null,
    appointmentAt: null,
    customerName: FAKE.people[s.i + 4],
    customerPhone: '9100 0000',
    incidentType: s.incident,
    claimType: null,
    assignedTo: null,
    assignedCce: FAKE.ccrs[s.i % 5],
    reportedAt: fakeDate(0, `0${8 - (s.i % 2)}:${10 + s.i * 5}`),
    resolvedAt: null,
    minutesSinceReport: s.minutes,
    vehicle: { vehicleNumber: FAKE.plates[s.i], model: FAKE.models[s.i], cceOwner: FAKE.ccrs[s.i % 5] },
    reportedByUser: { fullName: FAKE.people[s.i + 8] },
    assignedToUser: null,
    holderName: s.holder ?? null,
    mobilePhotos: [],
    mobileReport: null,
    sourceJob: s.withJob ? sourceJob(s.i) : null,
  }));
}

const closed = [0, 1].map((n) => ({
  ...cases()[0],
  id: `rc-closed-${n}`,
  status: 'RESOLVED',
  summary: n === 0 ? 'Battery jump-started on site' : 'Towed to workshop',
  vehicle: { vehicleNumber: FAKE.plates[20 + n], model: FAKE.models[n], cceOwner: 'Aiden' },
  resolvedAt: fakeDate(-1, '16:30'),
  holderName: 'Gareth',
  sourceJob: null,
}));

const api: ApiRoute[] = [
  { match: '/api/breakdowns', body: () => ({ success: true, data: [...cases(), ...closed], meta: { closedTotal: 2, closedReturned: 2 } }) },
  { match: '/api/detailing', method: 'GET', body: () => ({ success: true, data: { job: {
    ...sourceJob(0), id: 'rc-job-1', sn: 1, jobType: 'BREAKDOWN', pitstopOrderId: null, username: FAKE.people[4], username2: null,
    replacementVehicleModel: null, backToBack: null, sendToWorkshop: null, workshopScopes: [], pickUpBy: null, retBy: null, vehReplRemarks: null,
    rplVehLocation: null, userEmail: null, detailLink: null, jobTiming: null, jobCreationDate: fakeDate(0), dateOfActualDetail: null,
    taskStatus: 'TO_DO', latestJobRef: 'DJ-004240', photoUrls: [], jobScope: 'Breakdown',
  }, jobDate: '2026-12-03', timeSlot: 'BREAKDOWN' } }) },
];

export const scenes: Scene[] = [
  {
    id: 'recoveries-list',
    kind: 'desktop',
    path: '/recoveries',
    api,
    prepare: async (page) => {
      await page.getByRole('region', { name: 'Open recovery cases' }).waitFor();
    },
    marks: [
      { n: 1, selector: 'button:has-text("+ New breakdown")' },
      { n: 2, selector: 'input[aria-label="Search recovery cases"]' },
      { n: 3, selector: 'select[aria-label="Status"], [aria-label="Status"]' },
      { n: 4, selector: 'tbody tr:first-child td:first-child' },
      { n: 5, selector: 'tbody tr:first-child td:nth-last-child(2)' },
      { n: 6, selector: 'tbody tr:first-child button:has-text("Close")' },
    ],
  },
  {
    id: 'recoveries-case',
    kind: 'desktop',
    path: '/recoveries',
    api,
    prepare: async (page) => {
      await page.getByRole('region', { name: 'Open recovery cases' }).waitFor();
      await page.locator('tbody tr').first().locator('td:visible').nth(2).click();
      await page.getByRole('button', { name: 'SRT form' }).waitFor();
    },
    marks: [
      { n: 1, selector: '[aria-label^="Recovery case"] >> text=Recovery case' },
      { n: 2, selector: 'button:has-text("Close case")' },
      { n: 3, selector: 'button:has-text("SRT form")' },
      { n: 4, selector: 'button[aria-label^="Replacement needed for"], button[aria-label^="Assign replacement vehicle for"]' },
    ],
  },
];
