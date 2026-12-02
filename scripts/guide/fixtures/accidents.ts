import type { ApiRoute, Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

interface Seed {
  i: number;
  section: string;
  claim: string;
  workshop: number | null;
  cce: string;
  daysIn: number | null;
  ready: number | null;
  overdue?: boolean;
  remarks?: string;
  desc: string;
}

const SEEDS: Seed[] = [
  { i: 0, section: 'In Workshop', claim: 'OD', workshop: 3, cce: 'Aiden', daysIn: 14, ready: -3, overdue: true, remarks: 'Repair not done', desc: 'Front bumper and left headlamp damaged at traffic junction' },
  { i: 1, section: 'In Workshop', claim: 'TP', workshop: 1, cce: 'Brenda', daysIn: 6, ready: 2, remarks: 'Repair not done', desc: 'Rear-ended at traffic light, boot lid dented' },
  { i: 2, section: 'In Workshop', claim: 'OD', workshop: 5, cce: 'Calvin', daysIn: 3, ready: 5, remarks: 'Repair not done', desc: 'Right side mirror and door scratched in car park' },
  { i: 3, section: 'Active Backlog', claim: 'MS', workshop: null, cce: 'Daphne', daysIn: null, ready: null, remarks: 'Repair not done', desc: 'Minor scrape against pillar, awaiting workshop slot' },
  { i: 4, section: 'Active Backlog', claim: 'NC', workshop: null, cce: 'Ethan', daysIn: null, ready: null, remarks: 'Repair not done', desc: 'Cracked rear bumper, customer to confirm date' },
  { i: 5, section: 'Active Backlog', claim: 'OD', workshop: null, cce: 'Fiona', daysIn: null, ready: null, remarks: 'Repair not done', desc: 'Dent on left rear door from shopping trolley' },
  { i: 6, section: 'PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771', claim: 'NC', workshop: null, cce: 'Gareth', daysIn: null, ready: null, desc: 'Small scratch on front bumper, fix at next servicing' },
  { i: 7, section: 'REPAIR DONE PENDING FOR BILLING', claim: 'OD', workshop: 0, cce: 'Hannah', daysIn: 8, ready: -5, remarks: 'Repair done', desc: 'Front grille and bonnet repaired and repainted' },
  { i: 8, section: 'REPAIR DONE PENDING FOR BILLING', claim: 'TP', workshop: 2, cce: 'Isaac', daysIn: 10, ready: -4, remarks: 'Repair done', desc: 'Rear quarter panel repaired after third-party collision' },
];

function rows() {
  return SEEDS.map((s) => ({
    id: `acc-${s.i + 1}`,
    section: s.section,
    mxAccidentNo: `ACC-${2600 + s.i}`,
    orderId: null,
    vehicleNo: FAKE.plates[s.i + 20],
    vehicleModel: FAKE.models[s.i],
    dateOfAccident: `${String(20 - s.i).padStart(2, '0')}/11/2026 0930HRS`,
    reportingDate: fakeDate(-12 + s.i).slice(0, 10),
    cce: s.cce,
    claimType: s.claim,
    description: s.desc,
    excessAmount: s.claim === 'OD' ? '1000' : null,
    cxInvoiceNo: null,
    undertakingLetter: null,
    repairRemarks: null,
    actionFollowUp: null,
    remarks: s.remarks ?? null,
    workshop: s.workshop == null ? null : FAKE.workshops[s.workshop],
    estReadyDate: s.ready == null ? null : fakeDate(s.ready).slice(0, 10),
    dateInWs: s.daysIn == null ? null : fakeDate(-s.daysIn).slice(0, 10),
    dateReturn: null,
    tpInsurance: null,
    userDriver: FAKE.people[s.i],
    customer: FAKE.companies[s.i],
    sale: null,
    mxStatus: null,
    repairDoneAt: null,
    billedAt: null,
    mxClosedAt: null,
    daysInWs: s.daysIn,
    isOverdue: Boolean(s.overdue),
  }));
}

function stats() {
  const all = rows();
  const count = (key: string) => all.filter((r) => r.section === key).length;
  const by = (field: 'claimType' | 'cce') =>
    all.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r[field] as string]: (acc[r[field] as string] ?? 0) + 1 }), {});
  return {
    total: all.length,
    bySection: {
      'Active Backlog': count('Active Backlog'),
      'In Workshop': count('In Workshop'),
      'PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771': count('PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771'),
      'REPAIR DONE PENDING FOR BILLING': count('REPAIR DONE PENDING FOR BILLING'),
    },
    byClaimType: by('claimType'),
    byCce: by('cce'),
    overdue: all.filter((r) => r.isOverdue).length,
    inWorkshop: all.filter((r) => r.dateInWs).length,
  };
}

const api: ApiRoute[] = [
  { match: '/api/accidents', method: 'GET', body: (url: URL) => {
    const tab = url.searchParams.get('tab');
    if (tab === 'repair-done') return { success: true, data: [], stats: { total: 23, bySection: {}, byClaimType: {}, byCce: {}, overdue: 0, inWorkshop: 0 } };
    return { success: true, data: rows(), stats: stats() };
  } },
];

export const scenes: Scene[] = [
  {
    id: 'accidents-backlog',
    kind: 'desktop',
    path: '/accidents',
    api,
    prepare: async (page) => {
      await page.getByRole('tablist', { name: 'Accident registers' }).waitFor();
      await page.getByText(FAKE.plates[20]).first().waitFor();
    },
    marks: [
      { n: 1, selector: 'button:has-text("+ Log accident")' },
      { n: 2, selector: 'button:has-text("Overdue")' },
      { n: 3, selector: '[role="tablist"][aria-label="Accident registers"]' },
      { n: 4, selector: 'input[aria-label="Search accident cases"]' },
      { n: 5, selector: '[aria-label="Filter by CCE"]' },
      { n: 6, selector: 'tbody select, tbody [aria-label^="Repair status"]' },
    ],
  },
  {
    id: 'accidents-case',
    kind: 'desktop',
    path: '/accidents',
    api,
    prepare: async (page) => {
      await page.getByRole('tablist', { name: 'Accident registers' }).waitFor();
      await page.getByRole('button', { name: FAKE.plates[20] }).first().click();
      await page.getByRole('button', { name: /Mark repair done/ }).first().waitFor();
    },
    marks: [
      { n: 1, selector: '[role="dialog"] button:has-text("Mark repair done")' },
      { n: 2, selector: '[role="dialog"] >> text=Progress' },
    ],
  },
];
