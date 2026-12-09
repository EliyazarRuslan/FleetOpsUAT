/** The New / Edit Chauffeur Job form: its state, what it is ready to do, and the save body. Pure. */
import { chauffeurEndDate, chauffeurFareInput, type ChauffeurJob } from '@/lib/chauffeurJobs';
import type { LimousineSubcon } from '@/lib/limousineSubconRates';
import { formatTimeRange, hhmmToTime } from '@/lib/limousineTrip';
import type { CustomerAccount } from '../_components/CustomerAccountField';
import type { ChauffeurCostFacts } from './chauffeurCostPricing';
import { accountDisplayName } from './accountName';

export type AssignmentType = ChauffeurJob['jobType'];
export const ASSIGNMENT_TYPES: { value: AssignmentType; label: string }[] = [{ value: 'IN_HOUSE', label: 'In-House' }, { value: 'OUTSOURCE', label: 'Farm-Out' }];

export interface ChauffeurFormState {
  accountText: string; account: CustomerAccount | null; customerName: string; customerPhone: string; jobDate: string; startTime: string; endTime: string;
  jobType: AssignmentType; driverName: string; subcon: LimousineSubcon | null; location: string; enteringMalaysia: boolean; notes: string;
}

export const emptyChauffeurForm: ChauffeurFormState = {
  accountText: '', account: null, customerName: '', customerPhone: '', jobDate: '', startTime: '', endTime: '',
  jobType: 'IN_HOUSE', driverName: '', subcon: null, location: '', enteringMalaysia: false, notes: '',
};

/** Prefill from a saved job; the account is re-linked by id (null if it no longer exists). */
export const chauffeurFormOf = (j: ChauffeurJob, account: CustomerAccount | null): ChauffeurFormState => ({
  accountText: account ? accountDisplayName(account) : j.accountName, account, customerName: j.customerName, customerPhone: j.customerPhone,
  jobDate: j.jobDate, startTime: j.startTime.replace(':', ''), endTime: j.endTime.replace(':', ''),
  jobType: j.jobType, driverName: j.driverName, subcon: j.subconId ? { id: j.subconId, name: j.subconName } : null, location: j.location, enteringMalaysia: j.enteringMalaysia, notes: j.notes,
});

/** "0900hrs – 1700hrs", or across midnight "2200hrs – 6 Oct 2026 0200hrs". */
export const chauffeurSpanOf = (j: Pick<ChauffeurJob, 'jobDate' | 'startTime' | 'endTime'>) =>
  formatTimeRange(j.startTime, j.endTime, { pickupDate: j.jobDate, dropoffDate: chauffeurEndDate(j.jobDate, j.startTime, j.endTime) });

export interface ChauffeurFormFacts {
  start: string | null;
  end: string | null;
  sameTime: boolean;
  ready: boolean;
  farmOut: boolean;
  /** Priced as the form is filled — null until account, date, start and end are set. */
  costFacts: ChauffeurCostFacts | null;
}

export function chauffeurFormFacts(form: ChauffeurFormState): ChauffeurFormFacts {
  const start = hhmmToTime(form.startTime);
  const end = hhmmToTime(form.endTime);
  const sameTime = Boolean(start && end && start === end);
  const ready = Boolean(form.account && form.jobDate && start && end && !sameTime);
  const costFacts = ready && form.account && start && end
    ? { input: chauffeurFareInput({ jobDate: form.jobDate, startTime: start, endTime: end }), accountId: form.account.id, enteringMalaysia: form.enteringMalaysia }
    : null;
  return { start, end, sameTime, ready, farmOut: form.jobType === 'OUTSOURCE', costFacts };
}

/** POST / PUT body: the driver for In-House, the subcon for Farm-Out. */
export function chauffeurJobPayload(form: ChauffeurFormState, start: string | null, end: string | null) {
  return {
    accountId: form.account?.id, customerName: form.customerName, customerPhone: form.customerPhone, jobDate: form.jobDate, startTime: start, endTime: end,
    jobType: form.jobType, driverName: form.jobType === 'IN_HOUSE' ? form.driverName : '', subconId: form.jobType === 'OUTSOURCE' ? form.subcon?.id ?? '' : '',
    location: form.location, enteringMalaysia: form.enteringMalaysia, notes: form.notes,
  };
}

/** Hint under End time: the span once both times are valid, else how a next-day end works. */
export function endTimeHint(form: ChauffeurFormState, facts: ChauffeurFormFacts): string {
  const { start, end, sameTime } = facts;
  return start && end && !sameTime && form.jobDate ? chauffeurSpanOf({ jobDate: form.jobDate, startTime: start, endTime: end }) : 'Earlier than the start = the next day';
}

export function endTimeError(form: ChauffeurFormState, facts: ChauffeurFormFacts): string | undefined {
  if (form.endTime.length === 4 && !facts.end) return 'Use 0000–2359';
  return facts.sameTime ? 'End time must differ from the start' : undefined;
}
