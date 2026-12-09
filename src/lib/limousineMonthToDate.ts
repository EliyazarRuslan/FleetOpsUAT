/** Limousine → Analytics → Month-To-Date: job mix (In-house / Outsource),
 *  GBCR driver utilisation and in-house car usage for one month, up to today.
 *
 *  Target: a 44-hour week, worked Monday–Friday (8.8 hours a working day).
 *  Working days are the weekdays from the 1st up to today (the whole month
 *  for a past month), less public holidays — so the target grows through
 *  the current week. Hours worked on weekends still count, which is how a
 *  driver goes past 100%. */
import { chauffeurEndDate } from './chauffeurJobs';
import { effectiveDropoffTime, minutesBetween, parseLimousineNotes, PICKUP_TIME_RE, transferDropoffDate, tripLinesOf } from './limousineTrip';

export const WEEKLY_TARGET_HOURS = 44;
export const WORKING_DAYS_PER_WEEK = 5;
export const DAILY_TARGET_HOURS = WEEKLY_TARGET_HOURS / WORKING_DAYS_PER_WEEK;
/** Car day bands: under 4 hours, 4 to 8 hours, over 8 hours. */
export const CAR_DAY_SHORT_MAX = 4;
export const CAR_DAY_LONG_MIN = 8;

export interface MtdBookingRow { assetnum: string | null; start_date: string; end_date: string; status: string; notes: string | null }
export interface MtdChauffeurRow { jobDate: string; startTime: string | null; endTime: string | null; driverName: string | null; status: string | null; jobType?: string | null }
/** A WORKSHOP vehicle status: from / to are Singapore dates (to null while still in the workshop). */
export interface MtdWorkshopSpell { plate: string; from: string; to: string | null }

export interface MtdInput {
  /** YYYY-MM */
  month: string;
  /** Today in Singapore, YYYY-MM-DD */
  today: string;
  bookings: readonly MtdBookingRow[];
  chauffeurJobs: readonly MtdChauffeurRow[];
  /** Dropdown lists: every GBCR driver / in-house car shows, even with no hours. */
  drivers: readonly string[];
  cars: readonly string[];
  /** Plate → vehicle type, for "13-Seater (PD2757B)". */
  carTypes?: Readonly<Record<string, string>>;
  holidays: readonly string[];
  workshop: readonly MtdWorkshopSpell[];
}

export interface MtdJobMixRow { key: 'IN_HOUSE' | 'OUTSOURCE' | 'UNASSIGNED'; label: string; jobs: number; percent: number }
export interface MtdDriverRow { name: string; hours: number; percent: number }
export interface MtdCarRow { plate: string; label: string; short: number; medium: number; long: number; workshop: number; totalDays: number; percent: number }

export interface MonthToDate {
  month: string;
  from: string;
  /** Last day counted (today for the current month); null for a month not yet started. */
  to: string | null;
  workingDays: number;
  targetHours: number;
  jobMix: MtdJobMixRow[];
  totalJobs: number;
  drivers: MtdDriverRow[];
  cars: MtdCarRow[];
}

const DAY_MS = 86_400_000;
const toDay = (ymd: string) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)));
const fromDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (ymd: string, n: number) => fromDay(toDay(ymd) + n * DAY_MS);
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const round = (n: number, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp;
const percentOf = (part: number, whole: number) => (whole > 0 ? round((part / whole) * 100) : 0);
const cleanName = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ');
export const plateKey = (s: string) => s.replace(/\s+/g, '').toUpperCase();

/** Every date from `from` to `to`, inclusive. */
function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = toDay(from); d <= toDay(to); d += DAY_MS) out.push(fromDay(d));
  return out;
}

const isWeekday = (ymd: string) => { const w = new Date(toDay(ymd)).getUTCDay(); return w !== 0 && w !== 6; };

/** The month's counted span: the 1st to today (or the month's last day for a past month). */
export function monthToDateSpan(month: string, today: string): { from: string; to: string | null } {
  const from = `${month}-01`;
  const last = addDays(fromDay(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)), -1);
  if (today < from) return { from, to: null };
  return { from, to: today < last ? today : last };
}

/** Mon–Fri in the span, less public holidays. */
export function workingDaysIn(from: string, to: string | null, holidays: readonly string[]): number {
  if (!to) return 0;
  const off = new Set(holidays);
  return eachDay(from, to).filter((d) => isWeekday(d) && !off.has(d)).length;
}

/** Hours of a start → end span, split by calendar day: [[date, hours], …]. */
export function hoursByDay(startDate: string, startTime: string, endDate: string, endTime: string): [string, number][] {
  const total = minutesBetween(startDate, startTime, endDate, endTime);
  if (!(total > 0)) return [];
  const out: [string, number][] = [];
  const startMin = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3, 5));
  let left = total;
  let day = startDate;
  let used = 1440 - startMin;
  while (left > 0) {
    const mins = Math.min(left, used);
    out.push([day, mins / 60]);
    left -= mins;
    day = addDays(day, 1);
    used = 1440;
  }
  return out;
}

interface Work { driver: string; plate: string; days: [string, number][] }

/** An in-house Limousine job's driver, car and hours by day. A Transfer with
 *  no dropoff time counts as 1 hour. */
function limousineWork(b: MtdBookingRow, parsed: ReturnType<typeof parseLimousineNotes>): Work | null {
  if (parsed.jobType !== 'IN_HOUSE' || !YMD_RE.test(b.start_date)) return null;
  const plate = plateKey(parsed.vehicleName || b.assetnum || '');
  const driver = cleanName(parsed.driverName);
  const start = parsed.pickupTime;
  let days: [string, number][] = [[b.start_date, 0]];
  const dropoffTime = effectiveDropoffTime(parsed.serviceType, start, parsed.dropoffTime);
  if (start && PICKUP_TIME_RE.test(start) && dropoffTime && PICKUP_TIME_RE.test(dropoffTime)) {
    let end = parsed.serviceType === 'DISPOSAL' && YMD_RE.test(b.end_date) ? b.end_date : transferDropoffDate(b.start_date, start, dropoffTime);
    // Older Disposal jobs keep end_date = pickup date with an overnight dropoff: next day.
    if (end && minutesBetween(b.start_date, start, end, dropoffTime) <= 0) end = addDays(end, 1);
    const split = end ? hoursByDay(b.start_date, start, end, dropoffTime) : [];
    if (split.length) days = split;
  }
  return { driver, plate, days };
}

const isCancelled = (status: string | null) => /^CANCEL/i.test((status ?? '').trim());

export function buildMonthToDate(input: MtdInput): MonthToDate {
  const { month, today } = input;
  const { from, to } = monthToDateSpan(month, today);
  const workingDays = workingDaysIn(from, to, input.holidays);
  const targetHours = round(workingDays * DAILY_TARGET_HOURS);
  const inSpan = (d: string) => to !== null && d >= from && d <= to;

  const mix = { IN_HOUSE: 0, OUTSOURCE: 0, UNASSIGNED: 0 };
  const driverHours = new Map<string, { name: string; hours: number }>();
  const carDayHours = new Map<string, Map<string, number>>();
  const carNames = new Map<string, string>();

  const addDriver = (name: string, hours: number) => {
    if (!name || hours <= 0) return;
    const key = name.toLowerCase();
    const cur = driverHours.get(key);
    if (cur) cur.hours += hours; else driverHours.set(key, { name, hours });
  };
  const addCarDay = (plate: string, day: string, hours: number) => {
    const days = carDayHours.get(plate) ?? new Map<string, number>();
    days.set(day, (days.get(day) ?? 0) + hours);
    carDayHours.set(plate, days);
  };

  for (const b of input.bookings) {
    if (isCancelled(b.status) || !tripLinesOf(b.notes).length) continue;
    const parsed = parseLimousineNotes(b.notes);
    if (inSpan(b.start_date)) mix[parsed.jobType ?? 'UNASSIGNED'] += 1;
    const work = limousineWork(b, parsed);
    if (!work) continue;
    for (const [day, hours] of work.days) {
      if (!inSpan(day)) continue;
      addDriver(work.driver, hours);
      if (work.plate) {
        carNames.set(work.plate, carNames.get(work.plate) ?? cleanName(parsed.vehicleName || b.assetnum || work.plate));
        addCarDay(work.plate, day, hours);
      }
    }
  }

  for (const j of input.chauffeurJobs) {
    if (isCancelled(j.status) || !YMD_RE.test(j.jobDate)) continue;
    const farmOut = j.jobType === 'OUTSOURCE';
    // Farm-Out: a subcon's chauffeur — Outsource, and no GBCR driver hours.
    const driver = farmOut ? '' : cleanName(j.driverName);
    if (inSpan(j.jobDate)) mix[farmOut ? 'OUTSOURCE' : driver ? 'IN_HOUSE' : 'UNASSIGNED'] += 1;
    const { startTime, endTime } = j;
    if (!driver || !startTime || !endTime || !PICKUP_TIME_RE.test(startTime) || !PICKUP_TIME_RE.test(endTime)) continue;
    for (const [day, hours] of hoursByDay(j.jobDate, startTime, chauffeurEndDate(j.jobDate, startTime, endTime), endTime)) {
      if (inSpan(day)) addDriver(driver, hours);
    }
  }

  const totalJobs = mix.IN_HOUSE + mix.OUTSOURCE + mix.UNASSIGNED;
  const jobMix: MtdJobMixRow[] = [
    { key: 'IN_HOUSE' as const, label: 'Inhouse', jobs: mix.IN_HOUSE },
    { key: 'OUTSOURCE' as const, label: 'Outsource', jobs: mix.OUTSOURCE },
    { key: 'UNASSIGNED' as const, label: 'Not yet assigned', jobs: mix.UNASSIGNED },
  ].filter((r) => r.key !== 'UNASSIGNED' || r.jobs > 0).map((r) => ({ ...r, percent: percentOf(r.jobs, totalJobs) }));

  for (const name of input.drivers) {
    const n = cleanName(name);
    if (n && !driverHours.has(n.toLowerCase())) driverHours.set(n.toLowerCase(), { name: n, hours: 0 });
  }
  const drivers = [...driverHours.values()]
    .map((d) => ({ name: d.name, hours: round(d.hours), percent: percentOf(d.hours, targetHours) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

  for (const name of input.cars) {
    const plate = plateKey(name);
    if (plate && !carNames.has(plate)) carNames.set(plate, cleanName(name));
  }
  const holidaySet = new Set(input.holidays);
  const workingSet = new Set(to ? eachDay(from, to).filter((d) => isWeekday(d) && !holidaySet.has(d)) : []);
  const carTypes = Object.fromEntries(Object.entries(input.carTypes ?? {}).map(([p, t]) => [plateKey(p), t]));
  const cars = [...carNames.entries()].map(([plate, name]) => {
    const days = carDayHours.get(plate) ?? new Map<string, number>();
    let short = 0, medium = 0, long = 0;
    for (const hours of days.values()) {
      if (hours < CAR_DAY_SHORT_MAX) short += 1;
      else if (hours > CAR_DAY_LONG_MIN) long += 1;
      else medium += 1;
    }
    // Workshop: working days the car sat in the workshop without a job.
    const workshopDays = new Set<string>();
    for (const w of input.workshop) {
      if (plateKey(w.plate) !== plate || !to) continue;
      const end = w.to && w.to < to ? w.to : to;
      const start = w.from > from ? w.from : from;
      if (start > end) continue;
      for (const d of eachDay(start, end)) if (workingSet.has(d) && !days.has(d)) workshopDays.add(d);
    }
    const totalDays = short + medium + long;
    const type = carTypes[plate];
    return { plate, label: type ? `${type} (${name})` : name, short, medium, long, workshop: workshopDays.size, totalDays, percent: percentOf(totalDays, workingDays) };
  }).sort((a, b) => a.label.localeCompare(b.label, 'en', { sensitivity: 'base', numeric: true }));

  return { month, from, to, workingDays, targetHours, jobMix, totalJobs, drivers, cars };
}
