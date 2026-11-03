// Which visit the Early Job $25 rides on, from the job's server-owned
// workshop_scopes (Q1) - never from anything the phone sends.
import { normalizeWorkshopScopes, withPairSeqs } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { earlyVisitSeq } from '@/lib/claims/earlyJobMachine';
import type { ClaimExecutor } from './projectRunnerClaim';
import { mobileUserIdByEmail } from './earlyJobStore';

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

/** The early visit plus the CCR the $25 belongs to (the one who departed; null if unknown). */
export type EarlyReportTarget = EarlyVisit & { mobileUserId: string | null };

/**
 * The report to look at is the departed CCR's, even if the visit was reassigned
 * since; a legacy NULL-seq report is attributable only while that CCR still holds the pair.
 */
export async function reportTarget(
  executor: ClaimExecutor,
  early: EarlyVisit,
  ccrId: string | null,
): Promise<EarlyReportTarget> {
  const holder = early.ccrEmail ? (await mobileUserIdByEmail(executor, early.ccrEmail)) ?? null : null;
  const sameCcr = !ccrId || holder === ccrId;
  return { ...early, mobileUserId: ccrId ?? holder, ownPairs: sameCcr ? early.ownPairs : 0 };
}
