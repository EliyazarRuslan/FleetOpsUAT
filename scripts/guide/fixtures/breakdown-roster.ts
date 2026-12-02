import type { Scene } from '../scene';
import { FAKE } from './fake';

const MONTH = '2026-12';
const HOLIDAYS = ['2026-12-25'];
const CREW = [8, 9, 10, 11].map((p, i) => ({
  userId: `srt-${i + 1}`,
  name: FAKE.people[p],
  email: null,
  active: true,
}));

const pad = (n: number) => String(n).padStart(2, '0');
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const dayType = (iso: string) => (HOLIDAYS.includes(iso) || dow(iso) === 0 ? 'SUNPH' : dow(iso) === 6 ? 'SAT' : 'WEEKDAY');

/** Duty week index counted from Wed 2 Dec (week 0, the 1st is week -1). Main <- Standby 2 <- Standby 3 <- Main each Wednesday. */
function slotsFor(iso: string) {
  const dayNum = Number(iso.slice(8));
  const week = dayNum < 2 ? -1 : Math.floor((dayNum - 2) / 7);
  const at = (slot: number) => CREW[(((slot + week) % 3) + 3) % 3].userId;
  return { main: at(0), standby2: at(1), standby3: at(2) };
}

const REMARKS: Record<string, string> = {
  '2026-12-08': 'Swap approved with Standby 2',
  '2026-12-25': 'Public holiday',
};

const days = Array.from({ length: 31 }, (_, i) => {
  const date = `${MONTH}-${pad(i + 1)}`;
  const s = slotsFor(date);
  const weekend = dow(date) === 0 || dow(date) === 6;
  return {
    date,
    main: s.main,
    standby2: s.standby2,
    standby3: weekend ? null : s.standby3,
    remarks: REMARKS[date] ?? null,
    source: 'PLAN' as const,
  };
});

const RATE_AMOUNTS: Record<number, [number, number, number]> = { 1: [30, 50, 70], 2: [20, 35, 50], 3: [10, 20, 30] };
const DAY_TYPES = ['WEEKDAY', 'SAT', 'SUNPH'] as const;

const rates = ([1, 2, 3] as const).flatMap((slot) =>
  DAY_TYPES.map((dt, k) => ({
    id: slot * 10 + k,
    slot,
    dayType: dt,
    amount: RATE_AMOUNTS[slot][k],
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    userId: null,
    note: null,
  })),
).concat([
  { id: 91, slot: 1, dayType: 'WEEKDAY', amount: 35, effectiveFrom: '2026-12-01', effectiveTo: null, userId: CREW[0].userId, note: 'Lead SRT rate' } as never,
]);

function payoutRow(user: (typeof CREW)[number]) {
  const cells: Record<number, Record<string, { days: number; amount: number }>> = {};
  for (const slot of [1, 2, 3]) cells[slot] = { WEEKDAY: { days: 0, amount: 0 }, SAT: { days: 0, amount: 0 }, SUNPH: { days: 0, amount: 0 } };
  const working = { WEEKDAY: 0, SAT: 0, SUNPH: 0 } as Record<string, number>;
  for (const d of days) {
    const slotOf = d.main === user.userId ? 1 : d.standby2 === user.userId ? 2 : d.standby3 === user.userId ? 3 : 0;
    if (!slotOf) continue;
    const dt = dayType(d.date);
    const amt = slotOf === 1 && dt === 'WEEKDAY' && user.userId === CREW[0].userId ? 35 : RATE_AMOUNTS[slotOf][DAY_TYPES.indexOf(dt)];
    cells[slotOf][dt].days += 1;
    cells[slotOf][dt].amount += amt;
    working[dt] += 1;
  }
  const duty = Object.values(cells).flatMap((c) => Object.values(c)).reduce((s, c) => s + c.amount, 0);
  return { userId: user.userId, name: user.name, cells, dutyAmount: duty, adjustments: 0, total: duty, workingDays: working };
}

const payoutRows = CREW.slice(0, 3).map(payoutRow);
payoutRows[1].adjustments = 40;
payoutRows[1].total += 40;
payoutRows[2].adjustments = -15;
payoutRows[2].total -= 15;

const ADJUSTMENTS = [
  { id: 1, periodMonth: MONTH, userId: CREW[1].userId, amount: 40, reason: 'Covered an extra weekend call-out', createdBy: FAKE.people[1], createdAt: '2026-12-02T10:00:00+08:00' },
  { id: 2, periodMonth: MONTH, userId: CREW[2].userId, amount: -15, reason: 'Late check-in correction', createdBy: FAKE.people[1], createdAt: '2026-12-02T11:30:00+08:00' },
];

const api = [
  { match: '/api/breakdown-roster', body: { success: true, data: { days, crew: CREW, holidays: HOLIDAYS } } },
  { match: '/api/breakdown-roster/rates', body: { success: true, data: rates } },
  {
    match: '/api/breakdown-roster/payout',
    body: { success: true, data: { month: MONTH, from: `${MONTH}-01`, to: `${MONTH}-31`, rows: payoutRows, missingDates: [] } },
  },
  { match: '/api/breakdown-roster/adjustments', body: { success: true, data: ADJUSTMENTS } },
];

export const scenes: Scene[] = [
  {
    id: 'breakdown-roster-grid',
    kind: 'desktop',
    path: '/breakdown-roster?tab=roster',
    api,
    marks: [
      { n: 1, selector: '[role="tab"]:has-text("Rates")' },
      { n: 2, selector: '#roster-month' },
      { n: 3, selector: 'button:has-text("Generate month")' },
      { n: 4, selector: 'button:has-text("Edit roster")' },
      { n: 5, selector: 'tr[aria-current="date"]' },
      { n: 6, selector: 'th:has-text("Standby 2")' },
    ],
  },
  {
    id: 'breakdown-roster-rates',
    kind: 'desktop',
    path: '/breakdown-roster?tab=rates',
    api,
    marks: [
      { n: 1, selector: 'section[aria-label="Main rates"]' },
      { n: 2, selector: 'th:has-text("Day type"), th:has-text("Day")' },
      { n: 3, selector: 'text=Lead SRT rate' },
      { n: 4, selector: 'button:has-text("Edit rates")' },
    ],
  },
  {
    id: 'breakdown-roster-payout',
    kind: 'desktop',
    path: '/breakdown-roster?tab=payout',
    api,
    marks: [
      { n: 1, selector: '#payout-month' },
      { n: 2, selector: 'button:has-text("+ Adjustment")' },
      { n: 3, selector: 'th:has-text("Total")' },
      { n: 4, selector: 'section[aria-label="Adjustments"]' },
      { n: 5, selector: 'button:has-text("Export")' },
    ],
  },
];
