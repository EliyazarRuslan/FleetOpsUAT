import { sgDateString } from '@/lib/sgTime';
import type { VendorJobDetail, VendorQuotationDto } from '../../../_lib/types';

/** The stored instant as its Singapore calendar date ('' when unset). */
export const readyDateOf = (iso: string | null) => (iso ? sgDateString(new Date(iso)) : '');

export const SUPP_PENDING_REASON = 'Waiting for approval of the additional quote';

export interface JobState {
  original: VendorQuotationDto | null;
  supplementary: VendorQuotationDto | null;
  authorised: boolean;
  completed: boolean;
  /** When the vehicle was marked Ready to Return (timeline), if it was. */
  readyAt: string | null;
  readyBlockedReason: string | null;
  /** The vendor may start a new additional quote (none open right now). */
  canAddSupplementary: boolean;
}

const lastOfKind = (qs: VendorQuotationDto[], kind: string) => [...qs].reverse().find((q) => q.kind === kind) ?? null;

/** Which quote sections, banners and actions the job page shows. */
export function jobStateOf(job: Pick<VendorJobDetail, 'quotations' | 'jobStatus' | 'timeline'>): JobState {
  const original = lastOfKind(job.quotations, 'ORIGINAL') ?? job.quotations[job.quotations.length - 1] ?? null;
  const supplementary = lastOfKind(job.quotations, 'SUPPLEMENTARY');
  const ready = [...job.timeline].reverse().find((e) => e.kind === 'READY_RETURN');
  const completed = job.jobStatus === 'COMPLETED' || ready !== undefined;
  const authorised = original?.status === 'APPROVED';
  const suppPending = supplementary?.status === 'PENDING';
  return {
    original,
    supplementary,
    authorised,
    completed,
    readyAt: ready?.at ?? null,
    readyBlockedReason: suppPending ? SUPP_PENDING_REASON : null,
    canAddSupplementary: authorised && !completed && (supplementary === null || supplementary.status === 'APPROVED'),
  };
}
