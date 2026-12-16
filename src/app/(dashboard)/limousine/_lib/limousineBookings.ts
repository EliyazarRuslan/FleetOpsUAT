import { fmtNumber } from '@/lib/format/number';
import type { ChauffeurJob } from '@/lib/chauffeurJobs';
import { chauffeurJobStatus } from '@/lib/chauffeurJobs';
import {
  dropoffTimeOf, formatJobCard, formatJobDate, jobCodeOf, limousineJobIdDatePrefix, limousineJobStatus, LIMOUSINE_STATUS_LABEL,
  nextLimousineJobId, noAdditionalItems, parseLimousineNotes, pickupInstant, pickupTimeOf, serviceTypeOf, tripLinesOf,
  type AdditionalItems, type LimousineJobStatus, type MalaysiaDestination, type ServiceType,
} from '@/lib/limousineTrip';
import type { JobFareFacts } from '../_components/JobChargesPanel';
import type { CustomerAccount } from '../_components/CustomerAccountField';
import { CHAUFFEUR_STATUS_LABEL } from './chauffeurJobsApi';
import type { CalendarJob } from './jobCalendar';
import { companyOfCustomerName, normalizeJobId, type JobRow } from './jobList';

/** A stored Limousine job, as /api/bookings lists it. */
export interface Booking { id: string; assetnum: string; customer_name: string; customer_code: string; start_date: string; end_date: string; status: string; notes: string | null; created_at: string }
export interface AccountPersonInCharge { prefix: string; first_name: string; last_name: string; email: string; phone: string }
export interface LimousineAccount extends CustomerAccount {
  account_code: string | null;
  email: string;
  phone: string;
  street: string;
  zip: string;
  contacts: AccountPersonInCharge[];
  address: string;
  postal_code: string;
  cellular_phone: string;
  persons_in_charge: AccountPersonInCharge[];
  /** The Maximo customer number this account's jobs are invoiced to (FleetOps-held; null until typed in). */
  mx_customer?: string | null;
}

type StoredJob = Pick<Booking, 'status' | 'notes' | 'start_date' | 'end_date'>;

const pickupDateOf = (item: { start_date: string }) => String(item.start_date).slice(0, 10);

/** The saved end date for a Disposal or a timed Transfer. */
export function dropoffDateOf(item: { notes: string | null; end_date: string }): string | null {
  const serviceType = serviceTypeOf(item.notes);
  return (serviceType === 'Disposal' || (serviceType === 'Transfer' && dropoffTimeOf(item.notes)))
    ? String(item.end_date).slice(0, 10)
    : null;
}

/** Live status — an Assigned job reads Completed 24h after its saved dropoff (or pickup if no end time). */
export function bookingStatusOf(item: StoredJob, now: Date): LimousineJobStatus {
  return limousineJobStatus(item.status, item.notes, pickupDateOf(item), now, dropoffDateOf(item));
}

/** Limousine jobs (they carry trip lines) can have their details edited while
 *  PENDING, and once Completed too (they stay Completed); Unassign / Delete are
 *  for jobs not yet Completed. */
export function isEditableJob(item: { status: string; notes: string | null }, status: LimousineJobStatus): boolean {
  const stored = item.status.toUpperCase();
  return (stored === 'PENDING' || (stored === 'COMPLETED' && status === 'COMPLETED')) && tripLinesOf(item.notes).length > 0;
}

/** A stored job's facts for the fare calculation in Edit Charges. */
export function fareFactsOf(item: { notes: string | null; start_date: string; end_date: string; customer_code: string }): JobFareFacts {
  const p = parseLimousineNotes(item.notes);
  if (!p.serviceType) return null;
  const disposal = p.serviceType === 'DISPOSAL';
  return {
    serviceType: p.serviceType, accountId: item.customer_code, pickupDate: pickupDateOf(item), pickupTime: p.pickupTime,
    dropoffDate: disposal ? String(item.end_date).slice(0, 10) : null, dropoffTime: disposal ? p.dropoffTime : null,
    pickups: p.pickups, dropoffs: p.dropoffs, vehicleType: p.vehicleType,
    malaysiaDestination: disposal ? p.malaysiaDestination : null,
    items: p.items,
    peakEvent: p.peakEvent,
  };
}

/** "Start 12,345 · End 12,410 (65)" — whichever readings were recorded. */
export function mileageSummary(start: number | null, end: number | null): string {
  const n = (v: number) => fmtNumber(v);
  return [start != null && `Start ${n(start)}`, end != null && `End ${n(end)}`].filter(Boolean).join(' · ')
    + (start != null && end != null ? ` (${n(end - start)})` : '');
}

/** The job form's own fields (pickupTime / dropoffTime are HHMM digits as typed;
 *  malaysiaDisposal / malaysiaDestination are Disposal-only). */
export interface JobFormFields {
  serviceType: ServiceType | '';
  pickupDate: string;
  pickupTime: string;
  dropoffDate: string;
  dropoffTime: string;
  malaysiaDisposal: boolean;
  malaysiaDestination: MalaysiaDestination | '';
  items: AdditionalItems;
  peakEvent: boolean;
  guestName: string;
  guestPhone: string;
  notes: string;
}

export const EMPTY_JOB_FORM: JobFormFields = {
  serviceType: '', pickupDate: '', pickupTime: '', dropoffDate: '', dropoffTime: '', malaysiaDisposal: false, malaysiaDestination: '',
  items: { ...noAdditionalItems }, peakEvent: false, guestName: '', guestPhone: '', notes: '',
};

/** A stored job's form fields (Edit Details). */
export function jobFormOf(item: Booking): JobFormFields {
  const p = parseLimousineNotes(item.notes);
  return {
    serviceType: p.serviceType ?? '', pickupDate: pickupDateOf(item), pickupTime: p.pickupTime?.replace(':', '') ?? '',
    dropoffDate: dropoffDateOf(item) ?? '', dropoffTime: p.dropoffTime?.replace(':', '') ?? '',
    malaysiaDisposal: Boolean(p.malaysiaDestination), malaysiaDestination: p.malaysiaDestination ?? '',
    items: p.items, peakEvent: p.peakEvent, guestName: p.guestName, guestPhone: p.guestPhone, notes: p.notes,
  };
}

/** A stored job's job card, or null without a code, service type or pickup time. */
export function jobCardOfBooking(item: Booking): string | null {
  const p = parseLimousineNotes(item.notes);
  if (!p.jobCode || !p.serviceType || !p.pickupTime) return null;
  return formatJobCard({
    vehicleType: p.vehicleType, serviceType: p.serviceType, pickupDate: pickupDateOf(item), pickupTime: p.pickupTime,
    dropoffDate: dropoffDateOf(item), dropoffTime: p.dropoffTime, pickups: p.pickups, dropoffs: p.dropoffs,
    guestName: p.guestName, guestPhone: p.guestPhone, notes: p.notes, malaysiaDestination: p.malaysiaDestination,
    items: p.items, peakEvent: p.peakEvent, jobCode: p.jobCode,
  });
}

export interface JobIdPreview { value: string; hint: string }

const DAILY_LIMIT_MESSAGE = 'Daily limousine job ID limit reached (999)';

/** The next Job ID shown on New Job (the server assigns the real one). */
export function jobIdPreviewOf(state: { isError: boolean; isLoading: boolean; hasData: boolean }, jobs: readonly Booking[], now: Date): JobIdPreview {
  if (state.isError) return { value: 'Unavailable', hint: 'The server will assign the ID when the job is created.' };
  if (state.isLoading || !state.hasData) return { value: 'Loading…', hint: 'Loading the next available ID.' };
  try {
    const existingIds = jobs.flatMap((item) => {
      const code = jobCodeOf(item.notes);
      return code ? [code] : [];
    });
    return {
      value: nextLimousineJobId(limousineJobIdDatePrefix(now), existingIds),
      hint: 'Next available ID preview; the assigned ID is confirmed when the job is created.',
    };
  } catch (error) {
    if (!(error instanceof Error) || error.message !== DAILY_LIMIT_MESSAGE) throw error;
    return { value: '—', hint: 'Daily ID limit reached (999 jobs).' };
  }
}

/** The account's display code, else the company from the job's customer name. */
export function companyCodeOf(accounts: ReadonlyMap<string, LimousineAccount>, accountId: string, customerName: string): string {
  return accounts.get(accountId)?.account_code || companyOfCustomerName(customerName);
}

/** The Jobs list's rows. */
export function jobRowsOf(items: readonly Booking[], accounts: ReadonlyMap<string, LimousineAccount>, now: Date): JobRow[] {
  return items.map((item) => {
    const status = bookingStatusOf(item, now);
    return {
      id: item.id,
      jobCode: jobCodeOf(item.notes),
      company: companyCodeOf(accounts, item.customer_code, item.customer_name),
      companyName: accounts.get(item.customer_code)?.company_name ?? companyOfCustomerName(item.customer_name),
      date: pickupDateOf(item),
      time: pickupTimeOf(item.notes),
      dropoffTime: dropoffTimeOf(item.notes),
      dropoffDate: dropoffDateOf(item),
      createdAt: String(item.created_at ?? ''),
      assigned: status !== 'UNASSIGNED',
      farmOut: parseLimousineNotes(item.notes).jobType === 'OUTSOURCE',
      completed: status === 'COMPLETED',
    };
  });
}

/** The Calendar's Limousine jobs (those with trip lines). */
export function calendarJobsOf(items: readonly Booking[], accounts: ReadonlyMap<string, LimousineAccount>, now: Date): CalendarJob[] {
  return items.filter((item) => tripLinesOf(item.notes).length > 0).map((item) => {
    const p = parseLimousineNotes(item.notes);
    const startDate = pickupDateOf(item);
    const account = accounts.get(item.customer_code);
    const status = bookingStatusOf(item, now);
    return {
      id: item.id, kind: 'limousine' as const, jobCode: p.jobCode,
      company: account?.account_code || companyOfCustomerName(item.customer_name),
      accountId: item.customer_code || null, companyName: account?.company_name ?? companyOfCustomerName(item.customer_name),
      status, farmOut: p.jobType === 'OUTSOURCE', editable: isEditableJob(item, status), driver: p.driverName.trim() || null,
      vehicle: p.jobType === 'IN_HOUSE' ? p.vehicleName.trim() || null : null,
      startDate, startTime: p.pickupTime, endDate: dropoffDateOf(item) ?? startDate, endTime: p.dropoffTime,
    };
  });
}

/** A Limousine or Chauffeur job the header Job ID search (and the Unassigned alert) can find. */
export interface SearchJob {
  kind: 'limousine' | 'chauffeur';
  id: string;
  jobCode: string;
  company: string;
  date: string;
  statusLabel: string;
  start: Date | null;
  unassigned: boolean;
}

export function searchJobsOf(jobs: readonly Booking[], chauffeurJobs: readonly ChauffeurJob[], accounts: ReadonlyMap<string, LimousineAccount>, now: Date): SearchJob[] {
  const limousine = jobs.flatMap((item): SearchJob[] => {
    const jobCode = jobCodeOf(item.notes);
    if (!jobCode) return [];
    const status = bookingStatusOf(item, now);
    const date = pickupDateOf(item);
    return [{
      kind: 'limousine', id: item.id, jobCode,
      company: companyCodeOf(accounts, item.customer_code, item.customer_name),
      date, statusLabel: LIMOUSINE_STATUS_LABEL[status],
      start: pickupInstant(date, pickupTimeOf(item.notes) ?? ''), unassigned: status === 'UNASSIGNED',
    }];
  });
  const chauffeur = chauffeurJobs.map((j): SearchJob => {
    const status = chauffeurJobStatus(j, now);
    return {
      kind: 'chauffeur', id: j.id, jobCode: j.jobCode,
      company: companyCodeOf(accounts, j.accountId, j.accountName),
      date: j.jobDate, statusLabel: CHAUFFEUR_STATUS_LABEL[status],
      start: pickupInstant(j.jobDate, j.startTime), unassigned: status === 'UNASSIGNED',
    };
  });
  return [...limousine, ...chauffeur];
}

export const searchJobKey = (j: Pick<SearchJob, 'kind' | 'id'>) => `${j.kind}:${j.id}`;

export interface SearchOption { key: string; primary: string; secondary?: string | null; meta?: string }

/** Job ID search: the jobs whose code contains the typed ID. */
export function jobIdOptionsOf(searchJobs: readonly SearchJob[], text: string): SearchOption[] {
  const q = normalizeJobId(text);
  return q ? searchJobs.filter((j) => j.jobCode.toLowerCase().includes(q)).map((j) => ({
    key: searchJobKey(j), primary: `#${j.jobCode}`, secondary: `${j.company} · ${formatJobDate(j.date)}`,
    meta: `${j.kind === 'limousine' ? 'Limousine' : 'Chauffeur'} · ${j.statusLabel}`,
  })) : [];
}

/** Company search: accounts whose code or name contains the text. */
export function companyOptionsOf(accounts: readonly LimousineAccount[], text: string): SearchOption[] {
  const q = text.toLocaleLowerCase();
  return accounts
    .filter((a) => (a.account_code ?? '').toLocaleLowerCase().includes(q) || a.company_name.toLocaleLowerCase().includes(q))
    .map((a) => ({ key: a.id, primary: a.account_code || a.company_name, secondary: a.account_code ? a.company_name : null }));
}

/** The job the Job ID search names: the picked option, an exact code, or the only partial match — else why not. */
export function findSearchJob(searchJobs: readonly SearchJob[], text: string, optionKey: string | null): { job: SearchJob } | { message: string } {
  const q = normalizeJobId(text);
  const matches = searchJobs.filter((j) => j.jobCode.toLowerCase().includes(q));
  const job = (optionKey ? searchJobs.find((j) => searchJobKey(j) === optionKey) : undefined)
    ?? searchJobs.find((j) => j.jobCode.toLowerCase() === q)
    ?? (matches.length === 1 ? matches[0] : undefined);
  if (job) return { job };
  return { message: matches.length ? `${matches.length} jobs match — pick one from the list.` : `No job #${text.replace(/^#/, '').trim()}.` };
}
