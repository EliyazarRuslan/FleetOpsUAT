// The voucher editor's side of the job page's locked return stages: while the
// job has not reached its return moment (rental: a Close Rental visit; any
// other job: marked RTR) the voucher's return sections cannot be filled or
// signed either. Same rule as the job page (jobFacts.ts → stageOpen).
import { closedStageLine, formKindOf, jobFormKind, returnStageKeys, type JobFacts } from '@/lib/jobMarking/jobVoucher';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';

export interface ReturnStageLock {
  /** Return sections that stay closed for now. */
  closed: ReadonlySet<string>;
  /** Why, as the job page's chip says it: "Opens after RTR" / "Opens at Close Rental". */
  line: string;
}

export const NO_RETURN_LOCK: ReturnStageLock = { closed: new Set(), line: '' };

/**
 * The voucher's return sections still closed, or none: no job facts (no job,
 * card not found), a form that is not the job's exchange / rental form, the
 * job at its return moment, or a section already signed (it is read-only
 * anyway and stays visible as signed).
 */
export function returnStageLock(
  template: VoucherTemplate | null,
  facts: JobFacts | null,
  signedLegs: ReadonlySet<string>,
): ReturnStageLock {
  if (!template || !facts || facts.returnStagesOpen !== false) return NO_RETURN_LOCK;
  const kind = formKindOf(template.id);
  if (!kind || kind !== jobFormKind(facts)) return NO_RETURN_LOCK;
  const keys = returnStageKeys(kind);
  const closed = new Set(template.sections.flatMap((s) => (keys.has(s.key) && !signedLegs.has(s.key) ? [s.key] : [])));
  return closed.size === 0 ? NO_RETURN_LOCK : { closed, line: closedStageLine(facts) };
}
