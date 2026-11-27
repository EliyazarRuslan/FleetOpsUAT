import {
  disposalMinutes,
  effectiveDropoffTime,
  limousineJobStatus,
  parseLimousineNotes,
  minutesBetween,
  PICKUP_TIME_RE,
} from '@/lib/limousineTrip';
import { chauffeurEndDate, chauffeurJobStatus, type ChauffeurJob } from '@/lib/chauffeurJobs';

export type LimousineAnalyticsSource = 'total' | 'limousine' | 'chauffeur' | 'car';

export interface MonthlyHours {
  month: string;
  name: string;
  hours: number;
  source: LimousineAnalyticsSource;
}

export interface LimousineAnalyticsData {
  drivers: MonthlyHours[];
  cars: MonthlyHours[];
}

export interface LimousineBookingAnalyticsRow {
  assetnum: string | null;
  start_date: string;
  end_date: string;
  status: string;
  notes: string | null;
}

type ChauffeurAnalyticsJob = Pick<
  ChauffeurJob,
  'jobDate' | 'startTime' | 'endTime' | 'driverName' | 'status'
>;

function monthOf(date: string): string | null {
  return /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(date) ? date.slice(0, 7) : null;
}

function addHours(
  totals: Map<string, { month: string; name: string; source: LimousineAnalyticsSource; hours: number }>,
  month: string,
  name: string,
  source: LimousineAnalyticsSource,
  hours: number,
) {
  const cleanName = name.trim().replace(/\s+/g, ' ');
  if (!cleanName || !Number.isFinite(hours) || hours <= 0) return;
  const key = `${month}\u0000${source}\u0000${cleanName.toLowerCase()}`;
  const current = totals.get(key);
  if (current) current.hours += hours;
  else totals.set(key, { month, name: cleanName, source, hours });
}

export function buildLimousineAnalytics(
  bookings: readonly LimousineBookingAnalyticsRow[],
  chauffeurJobs: readonly ChauffeurAnalyticsJob[],
  now: Date = new Date(),
): LimousineAnalyticsData {
  const drivers = new Map<string, { month: string; name: string; source: LimousineAnalyticsSource; hours: number }>();
  const cars = new Map<string, { month: string; name: string; source: LimousineAnalyticsSource; hours: number }>();

  for (const booking of bookings) {
    if (limousineJobStatus(booking.status, booking.notes, booking.start_date, now, booking.end_date) !== 'COMPLETED') continue;
    const parsed = parseLimousineNotes(booking.notes);
    if ((parsed.serviceType !== 'DISPOSAL' && parsed.serviceType !== 'TRANSFER')
      || parsed.jobType !== 'IN_HOUSE' || !parsed.pickupTime) continue;
    // A Transfer without a DO time counts as 1 hour.
    const dropoffTime = effectiveDropoffTime(parsed.serviceType, parsed.pickupTime, parsed.dropoffTime);
    if (!dropoffTime) continue;
    const month = monthOf(booking.start_date);
    if (!month) continue;

    const minutes = disposalMinutes(booking.start_date, parsed.pickupTime, booking.end_date, dropoffTime);
    const hours = minutes / 60;
    if (!Number.isFinite(hours) || hours <= 0) continue;

    if (parsed.driverName) {
      addHours(drivers, month, parsed.driverName, 'limousine', hours);
      addHours(drivers, month, parsed.driverName, 'total', hours);
    }
    const car = parsed.vehicleName.trim() || booking.assetnum?.trim() || '';
    if (car) addHours(cars, month, car, 'car', hours);
  }

  for (const job of chauffeurJobs) {
    if (!job.driverName.trim() || chauffeurJobStatus(job, now) !== 'COMPLETED') continue;
    if (!PICKUP_TIME_RE.test(job.startTime) || !PICKUP_TIME_RE.test(job.endTime)) continue;
    const month = monthOf(job.jobDate);
    if (!month) continue;
    const endDate = chauffeurEndDate(job.jobDate, job.startTime, job.endTime);
    const hours = minutesBetween(job.jobDate, job.startTime, endDate, job.endTime) / 60;
    if (hours <= 0) continue;
    addHours(drivers, month, job.driverName, 'chauffeur', hours);
    addHours(drivers, month, job.driverName, 'total', hours);
  }

  const canonicalDriverNames = new Map<string, string>();
  for (const row of drivers.values()) {
    const key = row.name.toLowerCase();
    if (!canonicalDriverNames.has(key)) canonicalDriverNames.set(key, row.name);
  }
  const toRows = (source: Map<string, { month: string; name: string; source: LimousineAnalyticsSource; hours: number }>, driverRows = false) =>
    Array.from(source.values(), (row) => ({
      ...row,
      name: driverRows ? canonicalDriverNames.get(row.name.toLowerCase()) ?? row.name : row.name,
      hours: Math.round(row.hours * 100) / 100,
    }))
      .sort((a, b) => a.month.localeCompare(b.month) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.source.localeCompare(b.source));

  return { drivers: toRows(drivers, true), cars: toRows(cars) };
}
