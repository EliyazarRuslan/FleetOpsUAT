import type { Scene } from '../scene';
import { FAKE } from './fake';

const MONTH = '2026-11';
const PATH = `/management-dashboard?tab=jobs&month=${MONTH}&grain=day&cat=all&from=${MONTH}-01&to=${MONTH}-30`;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Deterministic small wobble so charts look lived-in without randomness. */
const wobble = (i: number, base: number, spread: number) => base + ((i * 7 + 3) % (spread + 1));

function buckets() {
  return Array.from({ length: 30 }, (_, i) => {
    const day = i + 1;
    const weekend = [0, 6].includes(new Date(Date.UTC(2026, 10, day)).getUTCDay());
    const detailing = weekend ? wobble(i, 2, 2) : wobble(i, 9, 6);
    const recovery = weekend ? wobble(i, 1, 2) : wobble(i, 4, 4);
    const created = detailing + recovery;
    const cancelled = i % 6 === 0 ? 1 : 0;
    const failed = i % 9 === 0 ? 1 : 0;
    const completed = Math.max(0, created - cancelled - failed - (i > 27 ? 3 : 0));
    return {
      key: `${MONTH}-${String(day).padStart(2, '0')}`,
      label: `${day} ${MONTH_NAMES[10]}`,
      created,
      createdDetailing: detailing,
      createdRecovery: recovery,
      completed,
      cancelled,
      failed,
      open: created - completed - cancelled - failed,
      completionPct: Math.round((completed / created) * 1000) / 10,
      failedPct: Math.round((failed / created) * 1000) / 10,
      cancelledPct: Math.round((cancelled / created) * 1000) / 10,
    };
  });
}

function jobsByBucket(bs: ReturnType<typeof buckets>) {
  const slots = ['0930', '1130', '1330', 'Breakdown'];
  const statuses = ['COMPLETED', 'COMPLETED', 'IN_PROGRESS', 'PENDING', 'COMPLETED', 'WORKSHOP'];
  return Object.fromEntries(
    bs.map((b, bi) => [
      b.key,
      Array.from({ length: Math.min(b.created, 6) }, (_, i) => ({
        id: `fake-${bi}-${i}`,
        ref: `JOB-${String(4100 + bi * 10 + i)}`,
        date: b.key,
        slot: slots[i % slots.length],
        category: i % 3 === 2 ? 'RECOVERY' : 'DETAILING',
        vehicle: FAKE.plates[(bi + i) % FAKE.plates.length],
        company: FAKE.companies[(bi + i) % FAKE.companies.length],
        cce: FAKE.ccrs[(bi + i) % FAKE.ccrs.length],
        crew: [FAKE.ccrs[(bi + i + 3) % FAKE.ccrs.length]],
        status: statuses[(bi + i) % statuses.length],
      })),
    ]),
  );
}

function jobsPayload() {
  const bs = buckets();
  return {
    success: true,
    data: {
      window: { from: `${MONTH}-01`, to: `${MONTH}-30`, grain: 'day', cat: 'all', month: MONTH },
      hero: { createdToday: 14, completedToday: 9, openBacklog: 37, completionPctMtd: 91.4, completionPctPrevMonth: 88.7 },
      buckets: bs,
      slotHeat: {
        rows: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
        cols: ['0930', '1130', '1330', 'Breakdown', 'Other'],
        matrix: [[34, 29, 18, 9, 4], [38, 31, 20, 11, 5], [36, 33, 17, 8, 6], [41, 30, 22, 12, 3], [35, 27, 15, 14, 7], [8, 6, 3, 5, 1], [4, 3, 2, 4, 1]],
      },
      jobsByBucket: jobsByBucket(bs),
    },
  };
}

function crewPayload() {
  const rows = FAKE.ccrs.slice(0, 9).map((name, i) => {
    const assigned = 46 - i * 3;
    const failed = i % 3 === 1 ? 2 : 0;
    const completed = assigned - failed - (i % 4);
    return {
      mobileUserId: String(100 + i),
      name,
      assigned,
      completed,
      failed,
      completionPct: Math.round((completed / assigned) * 1000) / 10,
      detailing: Math.round(completed * 0.7),
      recovery: completed - Math.round(completed * 0.7),
      workedDays: 22 - (i % 3),
      avgPerWorkedDay: Math.round((completed / (22 - (i % 3))) * 10) / 10,
      otHours: 12 - i,
      rank: i + 1,
    };
  });
  return {
    success: true,
    data: {
      window: { from: `${MONTH}-01`, to: `${MONTH}-30`, grain: 'day', cat: 'all', month: MONTH },
      leaderboard: rows,
      completionTrend: Array.from({ length: 12 }, (_, i) => ({ key: `k${i}`, label: `${i * 2 + 1} Nov`, completionPct: 84 + ((i * 5) % 11), completed: 30 + i, assigned: 36 + i })),
    },
  };
}

const API = [
  { match: '/api/management-dashboard/jobs', body: jobsPayload },
  { match: '/api/management-dashboard/crew', body: crewPayload },
];

export const scenes: Scene[] = [
  {
    id: 'management-dashboard-jobs',
    kind: 'desktop',
    path: PATH,
    api: API,
    marks: [
      { n: 1, selector: '[role="tablist"] >> text=Daily jobs' },
      { n: 2, selector: '[role="group"][aria-label="Date range"]' },
      { n: 3, selector: '[role="group"][aria-label="Job category"]' },
      { n: 4, selector: 'button:has-text("TV mode")' },
      { n: 5, selector: 'text=Created today' },
      { n: 6, selector: 'text=Outcome rates' },
    ],
  },
  {
    id: 'management-dashboard-crew',
    kind: 'desktop',
    path: `/management-dashboard?tab=crew&month=${MONTH}&grain=day&cat=all&from=${MONTH}-01&to=${MONTH}-30`,
    api: API,
    marks: [
      { n: 1, selector: '[role="tablist"] >> text=Crew performance' },
      { n: 2, selector: 'button:has-text("Export to Excel")' },
      { n: 3, selector: 'text=Crew completion %' },
      { n: 4, selector: 'text=Completed work by crew' },
    ],
  },
];
