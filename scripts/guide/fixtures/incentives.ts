import type { Scene } from '../scene';
import { FAKE } from './fake';

const MONTH = '2026-11';
const USER_ID = 'mob-fake-1';
const EMAIL = 'aiden@example.test';
const pad = (n: number) => String(n).padStart(2, '0');
const dateOf = (d: number) => `${MONTH}-${pad(d)}`;
/** 1 = Mon … 7 = Sun (Nov 2026 starts on a Sunday). */
const weekdayOf = (d: number) => ((d - 1) % 7 === 0 ? 7 : (d - 1) % 7);

const OT_DAYS: Record<number, { in: string; out: string; reason: string }> = {
  6: { in: '17:30', out: '19:15', reason: 'Late hand-over at customer site' },
  13: { in: '17:30', out: '20:00', reason: 'Two evening hand-overs' },
  20: { in: '17:30', out: '18:45', reason: 'Customer asked for evening pick-up' },
  26: { in: '17:30', out: '19:30', reason: 'Replacement vehicle delivery' },
};

const days = Array.from({ length: 30 }, (_, i) => {
  const d = i + 1;
  const weekday = weekdayOf(d);
  const worked = weekday <= 6 && d !== 14 && d !== 21;
  const jobs = worked ? (weekday === 6 ? 2 : 3 + (d % 3)) : 0;
  const ot = OT_DAYS[d];
  return {
    date: dateOf(d),
    weekday,
    publicHoliday: d === 8 ? 'Deepavali (observed)' : null,
    start: worked ? '08:30' : '',
    end: worked ? '17:30' : '',
    timeIn: worked ? '08:30' : '',
    timeOut: worked ? '17:30' : '',
    otTimeIn: ot?.in ?? '',
    otTimeOut: ot?.out ?? '',
    jobRefs: worked ? Array.from({ length: Math.min(jobs, 2) }, (_, k) => `CRSVC${30100 + d * 3 + k}`) : [],
    ot15: ot ? 1.5 : 0,
    ot20: 0,
    totalLessMeal: worked ? 8 : 0,
    lessStandbyHours: 0,
    standby: false,
    otCapped: false,
    tripsAmount: ot ? 12 : 0,
    tripsOverridden: false,
    attachOutAmount: 0,
    limoAmount: 0,
    allowanceTotal: ot ? 12 : 0,
    detailingJobs: jobs,
    breakdownJobs: 0,
    detailCount: jobs + (worked ? 1 : 0),
    recoveryFormJobs: 0,
    recoveryFormDetails: 0,
    declaredOtHours: ot ? 1.5 : 0,
    otReasons: ot ? [ot.reason] : [],
    remarks: weekday === 7 ? 'Off' : null,
    incentiveDeduction: 0,
    deductionRemarks: null,
    hasAdjustment: false,
    assignedJobs: jobs,
    assignedRecoveryJobs: 0,
    assignedJobRefs: [],
    rosterSlot: null,
    rosterDayType: null,
    rosterDutyAmount: 0,
    lineDeductions: 0,
  };
});

const zeroAuto = { otTripAmount: 0, detailingAmount: 0, dailyWdAmount: 0, saturdayAmount: 0, kpiAmount: 0, breakdownRosterAmount: 0, deductionsAmount: 0 };

const timesheet = {
  success: true,
  data: {
    employee: { mobileUserId: USER_ID, name: FAKE.people[0], email: EMAIL, employeeCode: 'E1042', department: 'After-sales', satGroup: null },
    month: MONTH,
    days,
    totals: {
      ot15: 6, ot20: 0, totalLessMeal: 160, standbyDays: 0, tripsAmount: 48, attachOutAmount: 0, limoAmount: 0,
      allowanceTotal: 48, detailingJobs: 78, breakdownJobs: 0, workedDays: 20, deductions: 20, rosterDuty: 0,
    },
    incentiveRows: [],
    mobileAmounts: {
      detailing: { ...zeroAuto, otTripAmount: 62, detailingAmount: 172, dailyWdAmount: 180, saturdayAmount: 80, kpiAmount: 0, deductionsAmount: 20 },
      recovery: { ...zeroAuto },
    },
    deductionsByCategory: { detailing: 20, recovery: 0 },
    rosterAdjustments: 0,
    pulse: {
      month: MONTH,
      monthToDate: 474,
      detailing: 352,
      recoveryDuty: 0,
      otTrips: 62,
      deductions: 20,
      projectedMonthEnd: 474,
      previousMonth: 431,
      daily: days.map((d) => ({ date: d.date, net: d.detailingJobs > 0 ? 10 + d.detailingJobs * 2 + (d.otTimeIn ? 12 : 0) : 0, slot: null })),
    },
  },
};

const employees = {
  success: true,
  data: FAKE.people.slice(0, 6).map((name, i) => ({
    mobileUserId: i === 0 ? USER_ID : `mob-fake-${i + 1}`,
    name,
    email: `${name.split(' ')[0].toLowerCase()}@example.test`,
    employeeCode: `E${1042 + i}`,
    department: 'After-sales',
    satGroup: null,
    monthJobs: 78 - i * 9,
  })),
};

const types = {
  success: true,
  data: ['$12/25 OT Trip', 'Detailing $2', '$10 Daily WD Incentive', '$20 Saturday Incentive', '$2 Mobile Allowance', 'KPI Incentive $50'].map((label, i) => ({
    id: i + 1, category: 'DETAILING', label, seq: i + 1, active: true,
  })),
};

const jobLine = (i: number, details: number, major: number) => ({
  kind: 'JOB' as const,
  id: `rep-${i}`,
  category: 'DETAILING' as const,
  jobRef: `CRSVC${30115 + i}`,
  vehicleNumber: FAKE.plates[30 + i],
  startTime: ['08:35', '10:20', '13:05', '15:10', '17:00'][i],
  otStart: null,
  otEnd: null,
  numDetails: details,
  majorClaimAmount: major,
  detailAmount: details * 2,
  tripAllowance: 0,
  amount: major + details * 2,
  visitSeq: null,
  remarks: null,
  detailReason: null,
  amendments: [],
  pendingDelta: null,
  deductions: [],
});

const receipt = {
  success: true,
  data: {
    date: dateOf(27),
    lines: [
      jobLine(0, 1, 0),
      jobLine(1, 2, 0),
      jobLine(2, 1, 0),
      jobLine(3, 3, 0),
      jobLine(4, 2, 25),
      {
        kind: 'DAILY_WD' as const,
        id: 'DAILY_WD:DETAILING',
        category: 'DETAILING' as const,
        amount: 10,
        evidence: { jobRefs: ['CRSVC30115', 'CRSVC30116'], note: '5 jobs assigned by CCE' },
        deductions: [],
      },
    ],
    dayDeduction: null,
    totals: { jobs: 5, detailingJobs: 5, recoveryJobs: 0, gross: 59, deductions: 0, net: 59, tripAllowance: 0 },
  },
};

const api = [
  { match: '/api/incentives/timesheet/employees', body: employees },
  { match: '/api/incentives/timesheet', body: timesheet },
  { match: '/api/incentives/timesheet/day', body: receipt },
  { match: '/api/settings/incentive-types', body: types },
];

const path = `/incentives?tab=time-record&month=${MONTH}&crew=${USER_ID}`;

export const scenes: Scene[] = [
  {
    id: 'incentives-record',
    kind: 'desktop',
    path,
    api,
    prepare: async (page) => {
      await page.getByText('Earnings ·').first().waitFor();
      await page.waitForTimeout(600);
    },
    marks: [
      { n: 1, selector: '#incentives-employee' },
      { n: 2, selector: '#incentives-month' },
      { n: 3, selector: 'section[aria-labelledby="earnings-pulse-title"]' },
      { n: 4, selector: 'h3:has-text("Detailing")' },
      { n: 5, selector: 'button:has-text("Export")' },
    ],
  },
  {
    id: 'incentives-day',
    kind: 'desktop',
    path,
    api,
    prepare: async (page) => {
      await page.getByText('Employee monthly time record ·').first().waitFor();
      await page.getByText('27 Nov').first().waitFor().catch(() => undefined);
      const row = page.locator('tr', { hasText: 'Fri' }).filter({ hasText: '27' }).first();
      await row.click();
      await page.getByText('Net for the day').waitFor();
      await page.getByText('Net for the day').scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
    },
    marks: [
      { n: 1, selector: 'th:has-text("No. of Detail")' },
      { n: 2, selector: 'th:has-text("Major claim $")' },
      { n: 3, selector: 'button[aria-label^="Deduct from"] >> nth=0' },
      { n: 4, selector: 'td:has-text("Net for the day")' },
    ],
  },
];
