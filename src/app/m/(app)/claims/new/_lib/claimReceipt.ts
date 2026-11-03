import type { PhotoUploadResult } from '@/lib/mobile/photoUpload';
import type { CompletionReceipt } from '@/lib/mobile/receipt';

interface ClaimReceiptInput {
  clientClaimId: string;
  categoryLabel: string;
  amountSgd: number;
  queued: boolean;
  /** Upload outcome; null when nothing was uploaded (no photos, or no session). */
  tally: PhotoUploadResult | null;
  picked: number;
  submittedAt: number;
}

/**
 * Receipt for a customer claim. A sent claim is "Submitted" — approval is a
 * separate status the office sets later; a queued one is still on the phone.
 */
export function claimReceipt(i: ClaimReceiptInput): CompletionReceipt {
  const t = i.tally;
  return {
    title: `${i.categoryLabel} claim`,
    plate: null,
    jobRef: null,
    visit: null,
    submittedAt: i.submittedAt,
    work: i.queued ? 'saved-on-phone' : 'submitted',
    queueId: i.clientClaimId,
    evidence: t
      ? { received: t.urls.length, onPhone: t.queued, needsRetry: t.rejected.length, lost: 0 }
      : { received: 0, onPhone: 0, needsRetry: 0, lost: i.picked },
    evidenceMatch: [{ field: 'clientClaimId', value: i.clientClaimId }],
    job: null,
    claim: { amountSgd: i.amountSgd },
    showOn: '/m/claims',
  };
}
