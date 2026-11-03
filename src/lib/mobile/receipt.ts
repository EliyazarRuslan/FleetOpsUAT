/**
 * Completion receipt — what a form leaves behind after its submit: vehicle,
 * visit, time, evidence received vs still on the phone, claim status and the
 * next useful action. Pure: the host passes the live queue snapshot.
 *
 * Honesty rules (pinned by receipt.test.ts):
 *  - Only a server-confirmed record is "Submitted"; a queued one is
 *    "Saved on this phone — waiting to send" until the queue drains it.
 *  - A claim is never "Approved" here — approval is a separate status.
 *  - A finished visit is "Your visit is done"; "Job completed" only when the
 *    server said the whole job closed.
 *  - The confirmation (check mark / haptic) is only for a fully received
 *    outcome — never for anything pending or failed.
 */
import type { QueuedItem } from '@/lib/offline/queue';
import { fmtSgTime } from '@/lib/sgTime';
import { formatSgd } from './format';
import { countEvidence, evidenceTotal, photoCount, photosFor, type EvidenceCounts, type EvidenceMatch } from './evidence';
import {
  CAPTURE_STATUS,
  EVIDENCE_NOT_KEPT,
  VISIT_STATUS,
  WORK_STATUS,
  receiptHeadline,
  resolveCaptureState,
  workStateFromQueued,
  type StatusWord,
  type WorkState,
} from './statusLanguage';

export interface ReceiptEvidence {
  /** Photos the server holds (already saved earlier + uploaded with this submit). */
  received: number;
  /** Parked in the offline queue at submit time (sends on its own). */
  onPhone: number;
  /** Parked pre-failed at submit time (refused) — needs a human on Sync. */
  needsRetry: number;
  /** Did not upload and was NOT kept (online-only flows). */
  lost: number;
}

export interface CompletionReceipt {
  /** What was submitted, e.g. "Recovery Form", "Breakdown report", "Claim". */
  title: string;
  plate: string | null;
  jobRef: string | null;
  visit: { index: number; total: number } | null;
  submittedAt: number;
  /** Outcome of the submit itself: server-confirmed, or parked in the queue. */
  work: 'submitted' | 'saved-on-phone';
  /** Queue id of the record (its client id) when it was parked. */
  queueId?: string | null;
  evidence: ReceiptEvidence;
  /** How queued photos for this record are recognised in the queue. */
  evidenceMatch: readonly EvidenceMatch[];
  /** Visit flows only — the server's word on whole-job closure (null = not a visit). */
  job: { completed: boolean } | null;
  /** A money claim filed with this submit (amount in SGD), or null. */
  claim: { amountSgd: number | null } | null;
  /** Pathname the receipt is shown on (where the form navigates after submit). */
  showOn: string;
  /** Extra way out when the receipt stays on the form itself. */
  back?: { label: string; href: string } | null;
}

export interface LiveQueue {
  items: readonly QueuedItem[];
  /** Ids of this receipt's queued writes already observed in a snapshot. */
  seen: ReadonlySet<string>;
  now: number;
}

export interface ReceiptLine {
  key: string;
  label: string;
  value: string;
  word?: StatusWord;
}

export interface ReceiptView {
  headline: StatusWord;
  /** One sentence under the headline (what happens next), or null. */
  note: string | null;
  lines: ReceiptLine[];
  actions: { label: string; href: string }[];
  /** Fully received — the only case that earns the check mark / haptic. */
  confirmed: boolean;
}

/** Queue ids this receipt follows (its record + its photos) in the snapshot. */
export function trackedIds(r: CompletionReceipt, items: readonly QueuedItem[]): string[] {
  const photos = photosFor(items, r.evidenceMatch).map((i) => i.id);
  const own = r.queueId && items.some((i) => i.id === r.queueId) ? [r.queueId] : [];
  return [...own, ...photos];
}

/** The record's live work state: queued item wins; drained after being seen = submitted. */
export function liveWorkState(r: CompletionReceipt, live: LiveQueue): WorkState {
  if (r.work === 'submitted' || !r.queueId) return r.work;
  const item = live.items.find((i) => i.id === r.queueId);
  if (item) return workStateFromQueued(item, live.now);
  return live.seen.has(r.queueId) ? 'submitted' : 'saved-on-phone';
}

export interface LiveEvidence extends EvidenceCounts {
  received: number;
  lost: number;
}

/** Evidence now: photos seen in the queue and since drained count as received. */
export function liveEvidence(r: CompletionReceipt, live: LiveQueue): LiveEvidence {
  const queued = photosFor(live.items, r.evidenceMatch);
  const queuedIds = new Set(queued.map((i) => i.id));
  const seenPhotos = [...live.seen].filter((id) => id !== r.queueId);
  const drained = seenPhotos.filter((id) => !queuedIds.has(id)).length;
  const base = { received: r.evidence.received + drained, lost: r.evidence.lost };
  if (seenPhotos.length === 0 && queued.length === 0) {
    return { ...base, onPhone: r.evidence.onPhone, uploading: 0, needsRetry: r.evidence.needsRetry };
  }
  return { ...base, ...countEvidence(queued, live.now) };
}

function evidenceValue(e: LiveEvidence): string {
  const parts = [
    e.received > 0 ? `${e.received} received` : null,
    e.uploading > 0 ? `${e.uploading} uploading` : null,
    e.onPhone > 0 ? `${e.onPhone} on this phone` : null,
    e.needsRetry > 0 ? `${e.needsRetry} need${e.needsRetry === 1 ? 's' : ''} retry` : null,
    e.lost > 0 ? `${e.lost} not received` : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(' · ') : 'No photos';
}

function evidenceWord(e: LiveEvidence): StatusWord | undefined {
  if (e.lost > 0 && e.needsRetry === 0) return EVIDENCE_NOT_KEPT;
  if (e.received + evidenceTotal(e) === 0) return undefined;
  return CAPTURE_STATUS[resolveCaptureState({ required: false, ...e })];
}

function visitLine(r: CompletionReceipt, work: WorkState): ReceiptLine | null {
  if (!r.job) return null;
  if (work !== 'submitted') {
    return { key: 'visit-state', label: 'Visit', value: 'Recorded once it is sent', word: WORK_STATUS['saved-on-phone'] };
  }
  const word = r.job.completed ? VISIT_STATUS['job-completed'] : VISIT_STATUS['visit-done'];
  return { key: 'visit-state', label: 'Visit', value: word.detail, word };
}

function claimLine(r: CompletionReceipt, work: WorkState): ReceiptLine | null {
  if (!r.claim) return null;
  const amount = r.claim.amountSgd != null ? `${formatSgd(r.claim.amountSgd)} · ` : '';
  const word = work === 'submitted' ? WORK_STATUS.submitted : WORK_STATUS['saved-on-phone'];
  return { key: 'claim', label: 'Claim', value: `${amount}Approval is separate`, word };
}

function identityLines(r: CompletionReceipt): ReceiptLine[] {
  const visit = r.visit ? `Visit ${r.visit.index} of ${r.visit.total}` : null;
  const job = [r.jobRef ? `Job ${r.jobRef}` : null, visit].filter(Boolean).join(' · ');
  const time = fmtSgTime(new Date(r.submittedAt));
  return [
    r.plate ? { key: 'vehicle', label: 'Vehicle', value: r.plate } : null,
    job ? { key: 'job', label: 'Job', value: job } : null,
    { key: 'time', label: r.work === 'submitted' ? 'Submitted' : 'Saved', value: time },
  ].filter((l): l is ReceiptLine => l !== null);
}

function noteFor(work: WorkState, e: LiveEvidence): string | null {
  if (work === 'saved-on-phone') return 'It sends automatically when you are back online.';
  if (work === 'needs-retry' || e.needsRetry > 0) return 'Something stopped sending — open Sync to retry.';
  const waiting = e.onPhone + e.uploading;
  if (waiting > 0) return `${photoCount(waiting)} still on this phone — they send automatically.`;
  if (e.lost > 0) return `${photoCount(e.lost)} did not reach the office.`;
  return null;
}

/** Everything the receipt shows, from the stored receipt + the live queue. */
export function deriveReceiptView(r: CompletionReceipt, live: LiveQueue): ReceiptView {
  const work = liveWorkState(r, live);
  const evidence = liveEvidence(r, live);
  const pendingEvidence = evidenceTotal(evidence) > 0;
  const lines = [
    ...identityLines(r),
    { key: 'evidence', label: 'Photos', value: evidenceValue(evidence), word: evidenceWord(evidence) },
    visitLine(r, work),
    claimLine(r, work),
  ].filter((l): l is ReceiptLine => l !== null);
  const actions = [
    work !== 'submitted' || pendingEvidence ? { label: 'Open Sync', href: '/m/sync' } : null,
    r.back ?? null,
  ].filter((a): a is { label: string; href: string } => a !== null);
  return {
    headline: receiptHeadline(work),
    note: noteFor(work, evidence),
    lines,
    actions,
    confirmed: work === 'submitted' && !pendingEvidence && evidence.lost === 0,
  };
}
