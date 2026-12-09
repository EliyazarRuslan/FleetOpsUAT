import type { LimousineJobContact, LimousineJobContactType } from '@/lib/limousineJobContacts';
import type { LimousineSubcon } from '@/lib/limousineSubconRates';
import { accountDisplayName } from './accountName';
import type { NewJobAccount, SavedJobAccountFields } from './newJob';

export interface AccountContact {
  prefix: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
}

/** An account as the New Job search returns it. */
export interface AccountMatch {
  id: string;
  account_code?: string | null;
  prefix: string;
  first_name: string;
  last_name: string;
  company_name: string;
  account_email: string;
  cellular_phone?: string;
  address?: string;
  postal_code?: string;
  persons_in_charge?: AccountContact[];
}

/** Edit Details: the saved job's account (null if it no longer exists) and fields. */
export interface NewJobAccountInitial {
  account: AccountMatch | null;
  fields: SavedJobAccountFields;
}

export type SearchField = 'account' | 'billing' | 'company';
export type AssignmentType = 'IN_HOUSE' | 'FARM_OUT';
export type JobDetailField =
  | 'bookedByName'
  | 'bookedByPhone'
  | 'bookedByEmail'
  | 'passengerName'
  | 'passengerPhone'
  | 'passengerEmail'
  | 'poClientRef';

export interface JobDetailFieldDef { key: JobDetailField; label: string; type?: 'tel' | 'email' }

export const JOB_DETAIL_FIELDS: readonly JobDetailFieldDef[] = [
  { key: 'bookedByName', label: 'Name' },
  { key: 'bookedByPhone', label: 'Phone No.', type: 'tel' },
  { key: 'bookedByEmail', label: 'Email', type: 'email' },
  { key: 'passengerName', label: 'Name' },
  { key: 'passengerPhone', label: 'Phone No.', type: 'tel' },
  { key: 'passengerEmail', label: 'Email', type: 'email' },
  { key: 'poClientRef', label: 'PO/Client Ref' },
];

export const CONTACT_FIELDS: Record<LimousineJobContactType, { name: JobDetailField; phone: JobDetailField; email: JobDetailField }> = {
  BOOKED_BY: { name: 'bookedByName', phone: 'bookedByPhone', email: 'bookedByEmail' },
  PASSENGER: { name: 'passengerName', phone: 'passengerPhone', email: 'passengerEmail' },
};

export const CONTACT_TYPE_LABEL: Record<LimousineJobContactType, string> = { BOOKED_BY: 'Booked By', PASSENGER: 'Passenger' };

/** The contact type a job-detail field belongs to (PO/Client Ref: none). */
export function contactTypeOfField(key: JobDetailField): LimousineJobContactType | null {
  if (key.startsWith('bookedBy')) return 'BOOKED_BY';
  return key.startsWith('passenger') ? 'PASSENGER' : null;
}

export function contactName(contact: AccountContact): string {
  return [contact.prefix, contact.first_name, contact.last_name].filter(Boolean).join(' ');
}

export function contactsFor(account: AccountMatch): AccountContact[] {
  return account.persons_in_charge?.length
    ? account.persons_in_charge
    : [{ prefix: account.prefix, first_name: account.first_name, last_name: account.last_name, email: account.account_email, phone: account.cellular_phone ?? '' }];
}

export function accountCode(account: AccountMatch): string {
  return account.account_code || account.company_name;
}

export type JobDetails = Record<JobDetailField, string>;

export interface AssignmentDetails {
  driver: string;
  car: string;
  startMileage: string;
  endMileage: string;
  /** In-House vehicle type. */
  model: string;
  /** Farm-Out vehicle type. */
  carType: string;
}

/** The Account / Assignment panel's data — what Create job is built from. */
export interface AccountParts {
  selectedAccount: AccountMatch | null;
  jobDetails: JobDetails;
  assignmentType: AssignmentType;
  assignmentDetails: AssignmentDetails;
  /** A saved Farm-Out source starts by name (id ''); it links to its Subcon Rates entry once the list loads. */
  subcon: LimousineSubcon | null;
}

/** Booked By and Passenger cleared — a different account has other contacts. */
export const CLEARED_CONTACT_DETAILS: Omit<JobDetails, 'poClientRef'> = {
  bookedByName: '', bookedByPhone: '', bookedByEmail: '', passengerName: '', passengerPhone: '', passengerEmail: '',
};

/** A blank panel, or a saved job's (Edit Details). */
export function accountPartsOf(initial?: NewJobAccountInitial): AccountParts {
  const f = initial?.fields;
  const farmOut = f?.assignmentType === 'FARM_OUT';
  return {
    selectedAccount: initial?.account ?? null,
    jobDetails: {
      bookedByName: f?.bookedBy.name ?? '',
      bookedByPhone: f?.bookedBy.phone ?? '',
      bookedByEmail: f?.bookedBy.email ?? '',
      passengerName: f?.passenger.name ?? '',
      passengerPhone: f?.passenger.phone ?? '',
      passengerEmail: f?.passenger.email ?? '',
      poClientRef: f?.poClientRef ?? '',
    },
    assignmentType: f?.assignmentType ?? 'IN_HOUSE',
    assignmentDetails: {
      driver: f?.driver ?? '',
      car: f?.car ?? '',
      startMileage: f?.startMileage ?? '',
      endMileage: f?.endMileage ?? '',
      model: farmOut ? '' : f?.vehicleType ?? '',
      carType: farmOut ? f?.vehicleType ?? '' : '',
    },
    subcon: f?.subconName ? { id: '', name: f.subconName } : null,
  };
}

/** Account number · Billing Contact · Company Name as first shown. */
export function searchValuesOf(account: AccountMatch | null | undefined, contact?: AccountContact): Record<SearchField, string> {
  const billing = contact ?? (account ? contactsFor(account)[0] : undefined);
  return {
    account: account ? accountCode(account) : '',
    billing: billing ? contactName(billing) : '',
    company: account?.company_name ?? '',
  };
}

/** What the panel hands to Create job (the subcon as picked — the page links a saved one by name). */
export function newJobAccountOf(parts: AccountParts): NewJobAccount {
  const { selectedAccount: account, jobDetails: d, assignmentType, assignmentDetails: a, subcon } = parts;
  return {
    account: account ? { id: account.id, name: accountDisplayName(account) } : null,
    bookedBy: { name: d.bookedByName, phone: d.bookedByPhone, email: d.bookedByEmail },
    passenger: { name: d.passengerName, phone: d.passengerPhone, email: d.passengerEmail },
    poClientRef: d.poClientRef,
    assignmentType,
    driver: a.driver,
    car: a.car,
    startMileage: a.startMileage,
    endMileage: a.endMileage,
    subcon: subcon ? { id: subcon.id, name: subcon.name } : null,
    vehicleType: assignmentType === 'IN_HOUSE' ? a.model : a.carType,
  };
}

/** What the panel reports when it starts from `initial` (blank when none). */
export function accountDraftOf(initial?: NewJobAccountInitial): NewJobAccount {
  return newJobAccountOf(accountPartsOf(initial));
}

const squash = (v: string) => v.trim().replace(/\s+/g, ' ');

/** The typed contact, trimmed (name with single spaces). */
export function typedContact(details: JobDetails, type: LimousineJobContactType): { fullName: string; phone: string; email: string } {
  const fields = CONTACT_FIELDS[type];
  return { fullName: squash(details[fields.name]), phone: details[fields.phone].trim(), email: details[fields.email].trim() };
}

/** The typed contact differs from the saved one picked. */
export function contactDetailsChanged(details: JobDetails, type: LimousineJobContactType, contact: LimousineJobContact): boolean {
  const typed = typedContact(details, type);
  return typed.fullName !== contact.fullName || typed.phone !== (contact.phone ?? '') || typed.email !== (contact.email ?? '');
}

/** Name, phone and email: all filled (`complete`) / any filled (`any`). */
export function contactFilled(details: JobDetails, type: LimousineJobContactType): { complete: boolean; any: boolean } {
  const fields = CONTACT_FIELDS[type];
  const values = [details[fields.name], details[fields.phone], details[fields.email]].map((v) => Boolean(v.trim()));
  return { complete: values.every(Boolean), any: values.some(Boolean) };
}

/** The job detail fields filled from a saved contact. */
export function detailsFromContact(type: LimousineJobContactType, contact: LimousineJobContact): Partial<JobDetails> {
  const fields = CONTACT_FIELDS[type];
  return { [fields.name]: contact.fullName, [fields.phone]: contact.phone ?? '', [fields.email]: contact.email ?? '' };
}
