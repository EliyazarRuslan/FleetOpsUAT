/**
 * Incentives loader — one Earnings Ledger month per active crew member, summed.
 *
 * Everything here comes from `loadLedgerMonth` and `buildPulse`, the same path
 * the Incentives page uses, so the dashboard can never quote a different figure
 * to management than the sheet the crew is paid from.
 *
 * A crew-month is a heavy load (timesheet + claims + roster), and the six-month
 * trend multiplies it, so each month is memoised for five minutes and the
 * per-crew fan-out is bounded. `cat` and `grain` are ignored: incentives always
 * show both categories for the whole month.
 */
import { foldIncentives, rosterOnlyMembers, type CrewIncentiveSource } from '@/lib/managementDashboard/incentivesFold';
import type { IncentiveTrendPoint, IncentivesPayload, Window } from '@/lib/managementDashboard/types';
import { buildPayout } from '@/server/breakdownRoster/payout';
import { autoNet } from '@/server/timesheet/autoIncentives';
import { loadLedgerMonth } from '@/server/timesheet/ledgerMonth';
import { buildPulse, futureRosterDuty, previousMonthOf } from '@/server/timesheet/pulse';
import { listTimesheetEmployees } from '@/server/timesheet/timesheet';
import { cached, pLimit } from './cache';

const CONCURRENCY = 4;
const TREND_MONTHS = 6;
const MONTH_TTL_MS = 300_000;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** One crew member's ledger month, or null when they have no timesheet for it. */
async function loadMember(
  employee: { mobileUserId: string; name: string },
  month: string,
): Promise<CrewIncentiveSource | null> {
  const ledger = await loadLedgerMonth(employee.mobileUserId, month);
  if (!ledger) return null;
  const { auto, timesheet } = ledger;
  const rosterFuture = futureRosterDuty(timesheet.days);
  const pulse = buildPulse(timesheet.days, auto, month, rosterFuture, null);
  return {
    mobileUserId: employee.mobileUserId,
    name: employee.name,
    detailing: autoNet(auto.detailing),
    recovery: autoNet(auto.recovery),
    rosterDuty: round2(auto.recovery.breakdownRosterAmount),
    deductions: round2(auto.detailing.deductionsAmount + auto.recovery.deductionsAmount),
    monthToDate: pulse.monthToDate,
    projected: pulse.projectedMonthEnd,
    futureRosterDuty: rosterFuture,
  };
}

/**
 * A rostered user with no ledger at all (no mobile account row): carry their
 * Roster > Payout total as recovery roster duty so the two pages agree.
 */
function rosterOnlySource(row: { mobileUserId: string; name: string; total: number }): CrewIncentiveSource {
  return {
    mobileUserId: row.mobileUserId,
    name: row.name,
    detailing: 0,
    recovery: row.total,
    rosterDuty: row.total,
    deductions: 0,
    monthToDate: row.total,
    projected: row.total,
    futureRosterDuty: 0,
  };
}

/** Roster payout rows for the month; an unavailable roster schema is logged and treated as empty. */
async function loadPayoutRows(month: string) {
  try {
    return (await buildPayout(month)).rows;
  } catch (error) {
    console.error('[managementDashboard/incentives] roster payout unavailable:', error);
    return [];
  }
}

/**
 * Rostered crew missing from the active-employee list (e.g. a deactivated
 * SRT still on the roster). The Roster > Payout report pays them, so the
 * dashboard must too — otherwise its roster duty falls short of that report.
 */
async function loadRosterOnlyCrew(month: string, known: readonly CrewIncentiveSource[]): Promise<CrewIncentiveSource[]> {
  const extras = rosterOnlyMembers(new Set(known.map((c) => c.mobileUserId)), await loadPayoutRows(month));
  return Promise.all(
    extras.map(async (row) => (await loadMember(row, month)) ?? rosterOnlySource(row)),
  );
}

/** Every active crew member's ledger month. Memoised — the trend re-reads months. */
function loadCrewMonth(month: string): Promise<CrewIncentiveSource[]> {
  return cached(
    `incentives:crew:${month}`,
    async () => {
      const employees = await listTimesheetEmployees(month);
      const limit = pLimit(CONCURRENCY);
      const rows = await Promise.all(employees.map((e) => limit(() => loadMember(e, month))));
      const crew = rows.filter((r): r is CrewIncentiveSource => r !== null);
      return [...crew, ...(await loadRosterOnlyCrew(month, crew))];
    },
    MONTH_TTL_MS,
  );
}

/** One trend point: the two incentive-table nets summed across the crew. */
async function loadTrendPoint(month: string): Promise<IncentiveTrendPoint> {
  const crew = await loadCrewMonth(month);
  const detailing = round2(crew.reduce((s, c) => s + c.detailing, 0));
  const recovery = round2(crew.reduce((s, c) => s + c.recovery, 0));
  return { month, total: round2(detailing + recovery), detailing, recovery };
}

/** The six months ending at `month`, oldest first. */
function trailingMonths(month: string): string[] {
  const months = [month];
  for (let i = 1; i < TREND_MONTHS; i += 1) months.unshift(previousMonthOf(months[0]));
  return months;
}

/** Incentives payload for the window's month. */
export async function loadIncentives(window: Window): Promise<IncentivesPayload> {
  const { month } = window;
  const months = trailingMonths(month);
  const limit = pLimit(2);
  const [trend, crew] = await Promise.all([
    Promise.all(months.map((m) => limit(() => loadTrendPoint(m)))),
    loadCrewMonth(month),
  ]);
  const previous = previousMonthOf(month);
  return foldIncentives({
    month,
    crew,
    trend,
    prevMonthTotal: trend.find((t) => t.month === previous)?.total ?? 0,
  });
}
