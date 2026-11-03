import type { CompletionReceipt, ReceiptEvidence } from '@/lib/mobile/receipt';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import { currentPairIndex } from './visitPairs';

/**
 * Receipt facts for a detailing / Recovery Form submit. Pure — reads what
 * the page already holds at submit time; nothing here is sent anywhere.
 */

export interface UploadTally {
  /** Photos picked on this phone for this submit (visit + checklist). */
  picked: number;
  /** Of those, uploaded now (server URLs). */
  uploaded: number;
  /** Of those, refused and parked pre-failed under Sync. */
  rejected: number;
  /** Photos the server already held for this visit before this submit. */
  alreadySaved: number;
  /** No session token = nothing was uploaded OR queued. */
  hadToken: boolean;
}

/** What the office has vs what is still on the phone, right after the uploads. */
export function uploadEvidence(t: UploadTally): ReceiptEvidence {
  if (!t.hadToken) return { received: t.alreadySaved, onPhone: 0, needsRetry: 0, lost: t.picked };
  return {
    received: t.alreadySaved + t.uploaded,
    onPhone: Math.max(0, t.picked - t.uploaded - t.rejected),
    needsRetry: t.rejected,
    lost: 0,
  };
}

/** "Visit 2 of 3" position of the caller's current visit, or null for a single-visit job. */
export function visitPosition(pairs: readonly MobileWorkshopPair[]): CompletionReceipt['visit'] {
  const idx = currentPairIndex(pairs);
  return idx < 0 || pairs.length < 2 ? null : { index: idx + 1, total: pairs.length };
}

export type DetailingReceiptBase = Omit<CompletionReceipt, 'work' | 'job' | 'showOn' | 'back' | 'submittedAt'>;

export interface DetailingReceiptInput {
  isRecovery: boolean;
  plate: string;
  detailNo: string;
  assignmentId: string;
  clientReportId: string;
  pairs: readonly MobileWorkshopPair[];
  claim: { majorJobClaim?: string; totalTripAllowance?: number };
  evidence: ReceiptEvidence;
}

/** Receipt base; the send decides `work`, `job`, `showOn`, `back` and the time. */
export function detailingReceiptBase(i: DetailingReceiptInput): DetailingReceiptBase {
  const amount = i.claim.totalTripAllowance;
  const hasClaim = Boolean(i.claim.majorJobClaim) || (amount != null && amount > 0);
  return {
    title: i.isRecovery ? 'Recovery Form' : 'Detailing Form',
    plate: i.plate.trim().toUpperCase() || null,
    jobRef: i.detailNo.trim() || null,
    visit: visitPosition(i.pairs),
    queueId: i.clientReportId,
    evidence: i.evidence,
    evidenceMatch: [{ field: 'jobId', value: i.assignmentId.trim() }],
    claim: hasClaim ? { amountSgd: amount ?? null } : null,
  };
}

/** Photos across checklist categories — picked files or uploaded URLs alike. */
export function countPhotos(byCategory: Partial<Record<string, readonly unknown[]>>): number {
  return Object.values(byCategory).reduce((n, list) => n + (list?.length ?? 0), 0);
}

/** Plate + "Job X · Visit 2 of 3" for the capture chip; jobId matches queued photos. */
export function captureContext(
  form: { vehicleNumber: string; detailNo: string },
  pairs: readonly MobileWorkshopPair[],
  jobId: string,
): { plate: string; visitLabel: string | null; jobId: string } {
  const visit = visitPosition(pairs);
  const parts = [form.detailNo.trim() ? `Job ${form.detailNo.trim()}` : null, visit ? `Visit ${visit.index} of ${visit.total}` : null];
  const label = parts.filter(Boolean).join(' · ');
  return { plate: form.vehicleNumber.trim().toUpperCase(), visitLabel: label || null, jobId: jobId.trim() };
}
