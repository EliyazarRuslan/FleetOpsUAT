/** Calendar tab — month / week grids and to-scale day timelines (pure helpers). */
import { shiftYmd } from '@/lib/limousineRepeat';
import { TRANSFER_DEFAULT_MINUTES } from '@/lib/limousineTrip';

export type CalendarJobKind = 'limousine' | 'chauffeur';
export type CalendarJobStatus = 'UNASSIGNED' | 'ASSIGNED' | 'COMPLETED';

export interface CalendarJob {
  id: string;
  kind: CalendarJobKind;
  jobCode: string | null;
  /** The account's display code (or a name from the job when it has none). */
  company: string;
  /** The linked account's id and full company name — matched by the Company search. */
  accountId: string | null;
  companyName: string;
  status: CalendarJobStatus;
  farmOut: boolean;
  /** Can be opened in Edit Details from the Calendar. */
  editable: boolean;
  /** The assigned driver's name, or null when none is set. */
  driver: string | null;
  /** The In-House car's plate (Limousine jobs), or null. */
  vehicle: string | null;
  /** YYYY-MM-DD */
  startDate: string;
  /** HH:MM, or null when no pickup time was saved. */
  startTime: string | null;
  /** YYYY-MM-DD — the start date unless the job runs onto a later day. */
  endDate: string;
  /** HH:MM, or null when no end time was saved. */
  endTime: string | null;
}

export const MINUTES_PER_DAY = 1440;
/** A job with a start but no end time (a Transfer without a DO time) is drawn this long — the
 *  same 1 hour it counts for in hours reports — and marked as open-ended. */
export const DEFAULT_DURATION_MIN = TRANSFER_DEFAULT_MINUTES;

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const dayIndex = (ymd: string) => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86_400_000);

/** Monday of the week holding `ymd`. */
export function weekStart(ymd: string): string {
  const dow = new Date(`${ymd}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return shiftYmd(ymd, -((dow + 6) % 7));
}

/** Mon → Sun of the week holding `ymd`. */
export function weekDays(ymd: string): string[] {
  const start = weekStart(ymd);
  return Array.from({ length: 7 }, (_, i) => shiftYmd(start, i));
}

/** The month of `ymd` as whole Mon–Sun weeks (leading / trailing days of the neighbouring months included). */
export function monthWeeks(ymd: string): string[][] {
  const first = `${ymd.slice(0, 7)}-01`;
  const weeks: string[][] = [];
  for (let day = weekStart(first); day.slice(0, 7) <= first.slice(0, 7) || weeks.length === 0; day = shiftYmd(day, 7)) {
    weeks.push(weekDays(day));
  }
  return weeks;
}

/** The same day in the month `delta` months away (clamped to that month's last day). */
export function shiftMonth(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + delta, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** Whether the job touches `ymd` (its start day, its end day or any day between). */
export function jobOnDay(job: CalendarJob, ymd: string): boolean {
  return job.startDate <= ymd && ymd <= lastDayOf(job);
}

/** The job's last calendar day: an end at exactly 00:00 belongs to the day before. */
function lastDayOf(job: CalendarJob): string {
  const end = job.endDate > job.startDate ? job.endDate : job.startDate;
  return end > job.startDate && job.endTime === '00:00' ? shiftYmd(end, -1) : end;
}

export interface DaySegment {
  job: CalendarJob;
  /** Minutes from 00:00 of the day. */
  start: number;
  end: number;
  /** The job carries on from the day before / onto the next day. */
  continuesBefore: boolean;
  continuesAfter: boolean;
  /** No end time saved — drawn DEFAULT_DURATION_MIN long. */
  openEnded: boolean;
}

/** The part of a timed job that falls on `ymd`, in minutes (null when it isn't on that day or has no time). */
export function segmentOnDay(job: CalendarJob, ymd: string): DaySegment | null {
  if (!job.startTime) return null;
  const startAbs = dayIndex(job.startDate) * MINUTES_PER_DAY + minutesOf(job.startTime);
  const openEnded = !job.endTime;
  let endAbs = openEnded
    ? startAbs + DEFAULT_DURATION_MIN
    : dayIndex(job.endDate > job.startDate ? job.endDate : job.startDate) * MINUTES_PER_DAY + minutesOf(job.endTime!);
  // An end at or before the start on the same day means it runs past midnight.
  if (endAbs <= startAbs) endAbs += MINUTES_PER_DAY;
  const dayStart = dayIndex(ymd) * MINUTES_PER_DAY;
  const dayEnd = dayStart + MINUTES_PER_DAY;
  if (endAbs <= dayStart || startAbs >= dayEnd) return null;
  return {
    job,
    start: Math.max(startAbs, dayStart) - dayStart,
    end: Math.min(endAbs, dayEnd) - dayStart,
    continuesBefore: startAbs < dayStart,
    continuesAfter: endAbs > dayEnd,
    openEnded,
  };
}

/** Stacks overlapping segments into lanes (each lane's bars never overlap). */
export function packLanes(segments: DaySegment[]): { segment: DaySegment; lane: number }[][] {
  const sorted = [...segments].sort((a, b) => a.start - b.start || b.end - a.end);
  const lanes: { segment: DaySegment; lane: number }[][] = [];
  const laneEnds: number[] = [];
  for (const segment of sorted) {
    let lane = laneEnds.findIndex((end) => end <= segment.start);
    if (lane === -1) { lane = laneEnds.length; lanes.push([]); }
    laneEnds[lane] = segment.end;
    lanes[lane].push({ segment, lane });
  }
  return lanes;
}

/** Jobs touching `ymd`, earliest first (untimed jobs last), then by Job ID. */
export function jobsOnDay(jobs: CalendarJob[], ymd: string): CalendarJob[] {
  return jobs.filter((j) => jobOnDay(j, ymd)).sort((a, b) =>
    (a.startDate < ymd ? '' : a.startTime ?? '99:99').localeCompare(b.startDate < ymd ? '' : b.startTime ?? '99:99')
    || (a.jobCode ?? '').localeCompare(b.jobCode ?? ''));
}

/** "All" in each Calendar filter (Driver / Company / Status). */
export const ALL = '';

export const CALENDAR_STATUS_FILTERS = ['UNASSIGNED', 'ASSIGNED', 'FARM_OUT', 'COMPLETED'] as const;
export type CalendarStatusFilter = (typeof CALENDAR_STATUS_FILTERS)[number];
export const CALENDAR_STATUS_LABEL: Record<CalendarStatusFilter, string> = {
  UNASSIGNED: 'Unassigned', ASSIGNED: 'Assigned', FARM_OUT: 'Farm-Out Assigned', COMPLETED: 'Completed',
};

/** The job's status as the Status filter reads it — Assigned splits into In-House and Farm-Out. */
export function statusFilterOf(job: CalendarJob): CalendarStatusFilter {
  return job.status === 'ASSIGNED' && job.farmOut ? 'FARM_OUT' : job.status;
}

const nameKey = (name: string) => name.trim().toLocaleLowerCase();
/** Plates compare without spaces ("SNZ 1071K" = "SNZ1071K"). */
const plateKey = (plate: string) => plate.replace(/\s+/g, '').toLocaleUpperCase();

/** Distinct non-blank names, A–Z (names that differ only in case / spacing count once). */
function distinctNames(names: (string | null)[]): string[] {
  const byKey = new Map<string, string>();
  for (const raw of names) {
    const name = raw?.trim();
    if (name && !byKey.has(nameKey(name))) byKey.set(nameKey(name), name);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

/** The drivers on these jobs, A–Z. */
export const driversOf = (jobs: CalendarJob[]) => distinctNames(jobs.map((j) => j.driver));
/** The vehicle plates on these jobs, A–Z. */
export const vehiclesOf = (jobs: CalendarJob[]) => distinctNames(jobs.map((j) => j.vehicle));
export interface CalendarFilters {
  /** ALL, or a driver's name / vehicle plate (case and spacing ignored). */
  driver: string;
  vehicle: string;
  /** Company search: a picked account (matched by id), else the typed text (in the account code or company name). */
  companyText: string;
  accountId: string | null;
  status: CalendarStatusFilter | typeof ALL;
}
export const DEFAULT_CALENDAR_FILTERS: CalendarFilters = { driver: ALL, vehicle: ALL, companyText: '', accountId: null, status: ALL };

function companyMatches(j: CalendarJob, f: CalendarFilters): boolean {
  if (f.accountId) return j.accountId === f.accountId;
  const q = nameKey(f.companyText);
  return !q || nameKey(j.company).includes(q) || nameKey(j.companyName).includes(q);
}

/** Jobs matching every set filter. */
export function filterCalendarJobs(jobs: CalendarJob[], f: CalendarFilters): CalendarJob[] {
  return jobs.filter((j) =>
    (f.driver === ALL || (j.driver != null && nameKey(j.driver) === nameKey(f.driver)))
    && (f.vehicle === ALL || (j.vehicle != null && plateKey(j.vehicle) === plateKey(f.vehicle)))
    && companyMatches(j, f)
    && (f.status === ALL || statusFilterOf(j) === f.status));
}

/** "09:00" from minutes after midnight (1440 reads 24:00). */
export function formatMinutes(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}
