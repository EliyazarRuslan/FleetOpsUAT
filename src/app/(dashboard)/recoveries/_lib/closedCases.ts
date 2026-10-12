// Heading for the Recoveries closed-case history. The count is the number of
// rows the pager walks through; a server-side cap is named, never silent.

import { caseStatus } from './caseStatus';

/** Closed cases per page in the history list. */
export const CLOSED_PAGE_SIZE = 20;

/** GET /api/breakdowns?includeResolved=true meta. */
export interface ClosedCasesMeta {
  closedTotal: number;
  closedReturned: number;
}

type Row = Parameters<typeof caseStatus>[0];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function closedCasesHeading(cases: Row[], meta: ClosedCasesMeta | null): { title: string; note: string } {
  const cancelled = cases.filter((c) => caseStatus(c) === 'CANCELLED').length;
  const resolved = cases.length - cancelled;
  const parts = [
    resolved > 0 && `${resolved} resolved`,
    cancelled > 0 && `${cancelled} cancelled`,
    meta && meta.closedTotal > meta.closedReturned && `latest ${meta.closedReturned} of ${meta.closedTotal} loaded`,
  ].filter(Boolean);
  return { title: plural(cases.length, 'closed case'), note: parts.join(' · ') };
}
