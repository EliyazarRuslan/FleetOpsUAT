import { MobileApiError } from '@/lib/mobile/client';
import { showReceipt } from '@/lib/mobile/receiptStore';
import { clearStableClientId } from '@/lib/offline/clientId';
import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { anySignPending, SIGNATURES_MISSING_CODE, SIGNATURES_MISSING_QUEUE_MESSAGE } from '@/lib/offline/conflict409';
import { listQueued } from '@/lib/offline/queue';
import type { buildReportPayload } from './reportPayload';
import type { DetailingReceiptBase } from './detailingReceipt';
import { staysOnPageAfterSubmit, type VehicleOutcomeState } from './vehicleOutcome';
import { dropRefusedSave } from './queuedMileageRestore';

interface SendDetailingReportArgs {
  assignmentId: string;
  clientReportId: string;
  payload: ReturnType<typeof buildReportPayload>;
  outcome: Pick<VehicleOutcomeState, 'parkedAtWorkshop'>;
  /** Jobs / Recovery list the form returns to. */
  homePath: string;
  /** The form's own pathname (receipt stays here on a scope-only completion). */
  pathname: string;
  replace: (path: string) => void;
  /** Multi-CCR job: only this CCR's scope closed — keep the form open. */
  onScopeOnly: () => void;
  receipt: DetailingReceiptBase;
}

/**
 * A voucher sign is still in this phone's queue (not set aside). The phone
 * counts it as signed, but the server has not seen it: a live Submit would be
 * refused, so the report queues behind it instead (the queue replays the sign
 * first, and a Submit refused while a sign is pending waits — conflict409.ts).
 * An unreadable queue sends live (the server check still runs).
 */
async function voucherSignQueued(): Promise<boolean> {
  try {
    return anySignPending(await listQueued());
  } catch (err) {
    console.warn('[detailing report] could not read the offline queue; sending live', err);
    return false;
  }
}

/**
 * Send the detailing report now, or queue it when offline / the link is dead
 * (clientReportId dedupes server-side; photos were already uploaded, queued,
 * or — if permanently refused — durably parked under Sync). A queued submit
 * navigates away as if it succeeded — it syncs on reconnect. Either way the
 * receipt says honestly which of the two happened. Queued too while a
 * voucher sign is still queued ({@link voucherSignQueued}).
 */
export async function sendDetailingReport(a: SendDetailingReportArgs): Promise<void> {
  const behindSign = await voucherSignQueued();
  const outcome = await submitOrQueue<{ id: string; jobCompleted?: boolean; scopeCompleted?: boolean }>({
    id: a.clientReportId,
    url: '/api/mobile/detailing-reports',
    body: a.payload,
    kind: 'detailing-report',
    conflictOn409: true,
    // If this queues, clear the client id once the queue actually drains
    // it (flushQueue) rather than only on a live send — otherwise a
    // background drain would leave the id stuck, and a fresh mount later
    // would dedupe a genuinely new report onto the now-drained one.
    scope: `detailing:${a.assignmentId}`,
    ...(behindSign ? { forceQueue: true } : {}),
  });
  if (outcome.status === 'queued') {
    showReceipt({ ...a.receipt, submittedAt: Date.now(), work: 'saved-on-phone', job: { completed: false }, showOn: a.homePath });
    a.replace(a.homePath);
    return;
  }
  if (outcome.status === 'conflict') {
    // Voucher stages unsigned: the server's own reason, so the page can say which and link to it.
    if (outcome.code === SIGNATURES_MISSING_CODE) {
      throw new MobileApiError(outcome.message || SIGNATURES_MISSING_QUEUE_MESSAGE, 409, SIGNATURES_MISSING_CODE);
    }
    throw new MobileApiError('Detailing report submission conflict — please retry', 409);
  }
  // Report was actually SENT (not queued) — safe to let the next visit to
  // this assignment mint a fresh client id.
  clearStableClientId(`detailing:${a.assignmentId}`);
  // A Save set aside for its mileage is moot now the report is filed.
  await dropRefusedSave(a.clientReportId).catch((err: unknown) => {
    console.error('[detailing report] failed to drop a mileage-refused save', err);
  });
  const job = { completed: outcome.data?.jobCompleted === true };
  // Multi-CCR job: this submit completed only this CCR's scope; other CCRs
  // are still outstanding so the job stays open. Keep the CCR on the page
  // with a success banner instead of treating it as whole-job completion.
  // ("Sent to workshop" also leaves the job open — parked for the CCE —
  // but this CCR is finished, so that leaves like a completion.)
  if (staysOnPageAfterSubmit(outcome.data, a.outcome)) {
    a.onScopeOnly();
    const back = { label: a.homePath === '/m/recoveries' ? 'Back to Recovery' : 'Back to Jobs', href: a.homePath };
    showReceipt({ ...a.receipt, submittedAt: Date.now(), work: 'submitted', job, showOn: a.pathname, back });
    return;
  }
  showReceipt({ ...a.receipt, submittedAt: Date.now(), work: 'submitted', job, showOn: a.homePath });
  a.replace(a.homePath);
}
