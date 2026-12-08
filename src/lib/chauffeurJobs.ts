/** Chauffeur jobs (Limousine page → Chauffeur) — a chauffeur service on its
 *  own: no vehicle and no vehicle rates. Priced from Rates → Chauffeur
 *  (hourly bands, minimum 8 hours) via calculateChauffeurFare. Stored in
 *  fc_chauffeur_jobs; charge lines in fc_chauffeur_job_charges. */
import { AUTO_COMPLETE_AFTER_MS, nextDailyJobId, pickupInstant, type JobType } from './limousineTrip';
import type { FareInput } from './limousineRates';

/** Job codes follow the Limousine logic with a C: "C" + the creation date
 *  (YYMMDD, Singapore) and the day's number, packed into six radix-32
 *  characters — C7P0AAH. Codes issued before (C + DDMMYY + running number,
 *  C05102601) still read. */
export const CHAUFFEUR_CODE_PREFIX = 'C';
export const CHAUFFEUR_CODE_RE = /^C(?:[0-9A-V]{6}|\d{8,9})$/;

/** The next Chauffeur job code for a YYMMDD date, given the codes already issued. */
export function nextChauffeurJobId(datePrefix: string, existing: readonly string[]): string {
  return nextDailyJobId(CHAUFFEUR_CODE_PREFIX, datePrefix, existing);
}
export const CHAUFFEUR_LOCATION_MAX = 300;
export const CHAUFFEUR_NOTES_MAX = 2000;

export interface ChauffeurJob {
  id: string;
  jobCode: string;
  /** The Limousine account (dbo.Limousine) the job is billed to, and its display name. */
  accountId: string;
  accountName: string;
  /** The customer on the day (like a Limousine job's guest). */
  customerName: string;
  customerPhone: string;
  /** YYYY-MM-DD */
  jobDate: string;
  /** HH:MM */
  startTime: string;
  /** HH:MM — at or before the start means the next day */
  endTime: string;
  /** In-House (our driver) or Farm-Out (OUTSOURCE — a subcon supplies the chauffeur). */
  jobType: JobType;
  /** In-House only. */
  driverName: string;
  /** Farm-Out only: the subcon (fc_limousine_subcons) and its name when chosen. */
  subconId: string;
  subconName: string;
  location: string;
  enteringMalaysia: boolean;
  notes: string;
  status: string;
  createdAt: string;
}

export type ChauffeurJobStatus = 'UNASSIGNED' | 'ASSIGNED' | 'COMPLETED';

/** End date: the job date, or the next day when the end time is not after the start. */
export function chauffeurEndDate(jobDate: string, startTime: string, endTime: string): string {
  if (endTime > startTime) return jobDate;
  const d = new Date(`${jobDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Who the job is assigned to: the driver (In-House) or the subcon (Farm-Out). */
export function chauffeurAssignee(job: Pick<ChauffeurJob, 'driverName'> & Partial<Pick<ChauffeurJob, 'jobType' | 'subconName'>>): string {
  return (job.jobType === 'OUTSOURCE' ? job.subconName ?? '' : job.driverName).trim();
}

/** Completed when stored so, or — once assigned (a driver, or a Farm-Out subcon) —
 *  24h past its end time (on the next day when it runs past midnight); otherwise
 *  Assigned once assigned. */
export function chauffeurJobStatus(job: Pick<ChauffeurJob, 'status' | 'driverName' | 'jobDate' | 'startTime' | 'endTime'> & Partial<Pick<ChauffeurJob, 'jobType' | 'subconName'>>, now: Date = new Date()): ChauffeurJobStatus {
  if (job.status.toUpperCase() === 'COMPLETED') return 'COMPLETED';
  if (!chauffeurAssignee(job)) return 'UNASSIGNED';
  const end = pickupInstant(chauffeurEndDate(job.jobDate, job.startTime, job.endTime), job.endTime);
  return end && now.getTime() - end.getTime() >= AUTO_COMPLETE_AFTER_MS ? 'COMPLETED' : 'ASSIGNED';
}

/** The job as the chauffeur calculation reads it (start → end, across midnight). */
export function chauffeurFareInput(job: Pick<ChauffeurJob, 'jobDate' | 'startTime' | 'endTime'>): FareInput {
  return {
    serviceType: 'DISPOSAL', pickupDate: job.jobDate, pickupTime: job.startTime,
    dropoffDate: chauffeurEndDate(job.jobDate, job.startTime, job.endTime), dropoffTime: job.endTime,
    pickups: [], dropoffs: [],
  };
}
