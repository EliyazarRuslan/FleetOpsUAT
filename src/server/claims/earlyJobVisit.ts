// Which visit the Early Job $25 rides on, from the job's server-owned
// workshop_scopes (Q1) - never from anything the phone sends.
import { normalizeWorkshopScopes, withPairSeqs } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { earlyVisitSeq } from '@/lib/claims/earlyJobMachine';

export interface EarlyVisit {
  seq: number;
  /** The early pair's CCR e-mail; null while Unassigned. */
  ccrEmail: string | null;
  /** How many pairs on the job that CCR holds (a legacy NULL-seq report is only attributable when 1). */
  ownPairs: number;
  startedAt: string | null;
  completedAt: string | null;
}

export const normEmail = (v: string | null | undefined): string => (v ?? '').trim().toLowerCase();

export function earlyVisitOf(
  job: { pairsRaw: string | null; jobRef: string | null; timeSlot: string | null },
): EarlyVisit | null {
  const pairs = withPairSeqs(normalizeWorkshopScopes(job.pairsRaw));
  const seq = earlyVisitSeq(pairs, job.jobRef, job.timeSlot);
  const pair = pairs.find((p) => p.seq === seq);
  if (seq === null || !pair) return null;
  const email = normEmail(pair.ccrEmail);
  return {
    seq,
    ccrEmail: email || null,
    startedAt: pair.startedAt ?? null,
    completedAt: pair.completedAt ?? null,
    ownPairs: email ? pairs.filter((p) => normEmail(p.ccrEmail) === email).length : 0,
  };
}
