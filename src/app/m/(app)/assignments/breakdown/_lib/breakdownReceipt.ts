import type { PhotoUploadResult } from '@/lib/mobile/photoUpload';
import type { CompletionReceipt, ReceiptEvidence } from '@/lib/mobile/receipt';

interface BreakdownReceiptInput {
  data: { id: string; status: string; photoTally?: PhotoUploadResult };
  clientReportId: string;
  jobRef: string | null;
  plate: string;
  picked: number;
  submittedAt: number;
}

/** No tally = no photo was picked, or there was no session to upload with. */
function tallyEvidence(tally: PhotoUploadResult | undefined, picked: number): ReceiptEvidence {
  if (!tally) return { received: 0, onPhone: 0, needsRetry: 0, lost: picked };
  return { received: tally.urls.length, onPhone: tally.queued, needsRetry: tally.rejected.length, lost: 0 };
}

/**
 * Receipt for a breakdown / accident report. `QUEUED_OFFLINE` is the hook's
 * synthetic status for a report parked in the queue — never "Submitted".
 * Photos are recognised by the ids the upload already carried: the shared
 * `clientReportId` (queued report) or the server `reportId` (sent report).
 */
export function breakdownReceipt(i: BreakdownReceiptInput): CompletionReceipt {
  const queued = i.data.status === 'QUEUED_OFFLINE';
  return {
    title: 'Breakdown report',
    plate: i.plate.trim().toUpperCase() || null,
    jobRef: i.jobRef,
    visit: null,
    submittedAt: i.submittedAt,
    work: queued ? 'saved-on-phone' : 'submitted',
    queueId: i.clientReportId,
    evidence: tallyEvidence(i.data.photoTally, i.picked),
    evidenceMatch: [
      { field: 'clientReportId', value: i.clientReportId },
      ...(queued ? [] : [{ field: 'reportId' as const, value: i.data.id }]),
    ],
    job: null,
    claim: null,
    showOn: '/m/assignments',
  };
}
