'use client';

import { useState, useSyncExternalStore } from 'react';
import Button from '@/components/ui/Button';
import { fmtSgDateTime } from '@/lib/sgTime';
import type { QueuedItem } from '@/lib/offline/queue';
import { describeQueuedItem } from '@/lib/offline/queueDescribe';
import { CHECK_IN_KIND, START_KIND } from '@/lib/offline/jobStart';
import { DEPART_KIND } from '@/lib/offline/jobDepart';
import { SIGNATURES_MISSING_CODE } from '@/lib/offline/conflict409';
import EvidenceWord from '@/components/mobile/kit/EvidenceWord';
import StatusWordBadge from '@/components/mobile/kit/StatusWordBadge';
import { EVIDENCE_STATUS, WORK_STATUS, photoRecoveryHint, type EvidenceState } from '@/lib/mobile/statusLanguage';
import { queuedWorkState, workRecoveryHint } from '@/lib/mobile/syncRecovery';

interface Props {
  item: QueuedItem;
  online: boolean;
  onRetry: (id: string) => Promise<unknown>;
  onDiscard: (id: string) => Promise<unknown>;
}

/** "30 Jul, 06:18" in Singapore time — see src/lib/sgTime.ts. */
function formatQueuedAt(ms: number): string {
  return fmtSgDateTime(new Date(ms));
}

/** A raw server error body looks like JSON or HTML — anything else is already human-readable text (e.g. a client-side pre-failure message from photoUpload.ts). */
function looksLikeRawBody(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith('{') || trimmed.startsWith('<');
}

/** Queued job check-in / start — server refusals mean "not authorised for this job" or "CCE decision pending", never a session problem. */
function isJobStartKind(item: QueuedItem): boolean {
  return item.kind === CHECK_IN_KIND || item.kind === START_KIND;
}

/** Plain-English translation of the last replay attempt — the item's own `lastError` wins when it is already human text; otherwise falls back to a status map. */
function describeFailure(item: QueuedItem): string {
  const status = item.lastStatus;
  const raw = item.lastError ?? '';
  // A replayed Depart refused (already started / window closed): not recorded.
  if (item.kind === DEPART_KIND && status === 409) return 'Depart not recorded — tell Traffic';
  if (isJobStartKind(item)) {
    if (status === 403) return 'Not the assigned SRT for this job';
    if (status === 409 && item.kind === START_KIND) {
      return 'Waiting on the CCE replacement decision — retry once it is set';
    }
  }
  if (raw && !looksLikeRawBody(raw)) return raw;
  // status 0 means "no network response" — that's a real connectivity issue
  // for a server replay, but for an item already marked `failed` (e.g. a
  // photo photoUpload.ts rejected client-side, never reaching the network)
  // it means the upload itself failed on this phone, not that we're offline.
  if (status === 0) return item.failed ? 'Upload failed on this phone' : 'No connection';
  if (status === 400) return 'Server rejected the request';
  if (status === 401 || status === 403) return 'Session expired — sign in again';
  if (status === 404) return 'Job no longer exists on the server';
  if (status === 413) return 'File too large';
  if (status === 415) return 'Unsupported file type';
  if (status === 422) return 'Server rejected the data';
  if (status === 429) return 'Server busy — will retry';
  if (status != null && status >= 500) return 'Server error — will retry';
  return status != null ? `HTTP ${status}` : raw;
}

/** True when the raw error body is worth showing verbatim as a second line — only for actual server bodies (400/422/5xx) not already surfaced as the headline. */
function hasMeaningfulDetail(item: QueuedItem): boolean {
  const raw = item.lastError;
  if (!raw || !looksLikeRawBody(raw)) return false;
  const status = item.lastStatus;
  return status === 400 || status === 422 || (status != null && status >= 500);
}

/** True when a flush-style result ({sent, failed}) still has failures — the row wasn't cleared by this attempt. */
function stillFailing(result: unknown): boolean {
  return (
    typeof result === 'object' &&
    result !== null &&
    'failed' in result &&
    typeof (result as { failed: unknown }).failed === 'number' &&
    (result as { failed: number }).failed > 0
  );
}

/** True for `retryItem`'s `{ inFlight: true }` result — the claim went live between render and click; see `useOfflineQueue.ts`'s `retryItemShared`. */
function isInFlightResult(result: unknown): boolean {
  return (
    typeof result === 'object' &&
    result !== null &&
    'inFlight' in result &&
    (result as { inFlight: unknown }).inFlight === true
  );
}

/** Confirmation copy for the destructive action, keyed by kind — a photo is the only copy of the capture. */
function confirmMessage(kind: string, label: string, target: string): string {
  if (kind === 'mobile-photo') {
    return `Delete this photo${target ? ` (${target})` : ''}?\n\nIt is only stored on this phone. Discarding deletes it permanently — it cannot be recovered or re-sent.`;
  }
  return `Discard this ${label.toLowerCase()}${target ? ` (${target})` : ''}?\n\nIt will never be sent and the captured data is lost.`;
}

/**
 * True for an item `flushQueue`/the worker set aside because of a
 * `conflictOn409` conflict (see `queue.ts`'s `QueuedItem.conflictOn409`
 * doc) — someone else changed the record first. Retrying resends the exact
 * same body, which will hit the exact same 409 every time: a dead end, not
 * a transient failure. The only useful action is discarding this copy.
 *
 * `job-start` is exempt: its 409 means REPLACEMENT_DECISION_PENDING (see
 * `jobStart.ts`'s module doc), a refusal that becomes retryable again once
 * the CCE sets the replacement Yes/No — not a dead end.
 */
function isDeadEndConflict(item: QueuedItem): boolean {
  return (
    Boolean(item.failed) &&
    item.lastStatus === 409 &&
    Boolean(item.conflictOn409) &&
    item.kind !== START_KIND &&
    !signaturesMissing(item)
  );
}

/**
 * A Submit set aside because voucher stages were unsigned (409
 * SIGNATURES_MISSING, recorded as `lastCode`): the same body succeeds once
 * the CCR signs, so it is retryable, unlike other conflicts.
 */
function signaturesMissing(item: QueuedItem): boolean {
  return Boolean(item.failed) && item.lastStatus === 409 && item.lastCode === SIGNATURES_MISSING_CODE;
}

/**
 * True while some OTHER replayer (the worker's Background Sync, or a live
 * `submitOrQueue` send) is sending this EXACT record right now — see
 * `queue.ts`'s `claimQueued`. Retrying here would fire a concurrent second
 * send of the same body — a duplicate photo for `/api/mobile/photos`,
 * which has no server-side dedupe — so Retry is disabled while this holds.
 */
function isLiveClaim(claimedUntil: number | undefined): boolean {
  return claimedUntil != null && claimedUntil > Date.now();
}

/**
 * `useSyncExternalStore` subscribe function for {@link useLiveClaim}: the
 * "external system" here is the wall clock itself. Schedules exactly one
 * timer (clamped to fire `claimedUntil + 250ms`, a clock-skew buffer) that
 * tells React to re-read the snapshot — i.e. re-run {@link isLiveClaim} —
 * once the claim can no longer still be live. A claim clearing does not
 * always change the item OBJECT itself (a network-error write-back strips
 * `claimedUntil` without touching `attempts`/`failed`/`lastStatus`), and a
 * claim can simply time out with no replayer left to write anything back
 * at all — without this timer the row would keep showing "Sending…" until
 * an unrelated poll happened to rebuild the shared view. A fresh
 * `claimedUntil` gets a fresh closure here (React resubscribes whenever
 * the `subscribe` function identity changes), so a prop change is picked
 * up too.
 */
function subscribeToClaimExpiry(claimedUntil: number | undefined) {
  return (onStoreChange: () => void) => {
    if (claimedUntil == null) return () => undefined;
    const msLeft = claimedUntil - Date.now();
    if (msLeft <= 0) return () => undefined;
    const timer = setTimeout(onStoreChange, msLeft + 250);
    return () => clearTimeout(timer);
  };
}

/**
 * Whether `claimedUntil` is still live, kept in sync with the wall clock
 * via `useSyncExternalStore` — the React-blessed way to read a value that
 * changes outside a render (`Date.now()`) without tripping the "no impure
 * call during render" rule a plain `Date.now()` comparison in the render
 * body would.
 */
function useLiveClaim(claimedUntil: number | undefined): boolean {
  return useSyncExternalStore(
    subscribeToClaimExpiry(claimedUntil),
    () => isLiveClaim(claimedUntil),
  );
}

/**
 * Runs one row action (retry/discard): sets `busy`, clears any prior error,
 * reports a failure with a generic message, always clears `busy` after.
 * Pulled out of the component so its try/catch/finally doesn't add to the
 * component function's own control-flow complexity.
 */
async function runAction(
  fn: () => Promise<unknown>,
  itemId: string,
  setBusy: (busy: boolean) => void,
  setError: (message: string | null) => void,
  onResult?: (result: unknown) => void,
): Promise<void> {
  setBusy(true);
  setError(null);
  try {
    const result = await fn();
    onResult?.(result);
  } catch (err) {
    console.error('[sync] action failed', itemId, err);
    setError('Could not complete — try again.');
  } finally {
    setBusy(false);
  }
}

/** Maps a `retryItem` outcome to the error banner text, or `null` when nothing needs to be shown. */
function retryResultMessage(result: unknown): string | null {
  if (isInFlightResult(result)) return 'Already sending…';
  if (stillFailing(result)) return 'Still failing';
  return null;
}

/** `"Retry Voucher draft — voucher 7"` — shared shape for both action buttons' `aria-label`. */
function actionAriaLabel(prefix: string, label: string, target: string): string {
  return `${prefix} ${label}${target ? ` — ${target}` : ''}`;
}

/** Photos speak the evidence vocabulary: set aside = Needs retry, live claim = Uploading, else On this phone. */
function photoEvidenceState(item: QueuedItem, liveClaim: boolean): EvidenceState {
  if (item.failed) return 'needs-retry';
  return liveClaim ? 'uploading' : 'on-phone';
}

/** Photos show their evidence state; every other write shows its work state — same words as the rest of the app. */
function RowStateBadge({ item, liveClaim }: { item: QueuedItem; liveClaim: boolean }) {
  if (item.kind === 'mobile-photo') return <EvidenceWord word={EVIDENCE_STATUS[photoEvidenceState(item, liveClaim)]} />;
  return <StatusWordBadge word={WORK_STATUS[queuedWorkState(item.failed, liveClaim)]} className="shrink-0" />;
}

/** The plain-language next step for this item. */
function recoveryHint(item: QueuedItem, online: boolean, liveClaim: boolean): string {
  if (signaturesMissing(item) && !liveClaim) return 'Sign it on the voucher, then tap Retry now.';
  if (item.kind === 'mobile-photo') return photoRecoveryHint(photoEvidenceState(item, liveClaim), item.lastStatus, online);
  return workRecoveryHint(queuedWorkState(item.failed, liveClaim), item.kind, item.lastStatus, online, Boolean(item.needsAttention));
}

/** Recovery step, what went wrong last time, and the dead-end hint. */
function RowNotes({ item, online, liveClaim, deadEndConflict }: { item: QueuedItem; online: boolean; liveClaim: boolean; deadEndConflict: boolean }) {
  return (
    <>
      {!deadEndConflict && <p className="mt-2 text-mobile-support text-neutral-700">{recoveryHint(item, online, liveClaim)}</p>}
      {item.lastError && (
        <>
          <p className="mt-2 rounded-md bg-[var(--color-surface)] px-2 py-1 text-mobile-label text-neutral-700">
            {describeFailure(item)}
          </p>
          {hasMeaningfulDetail(item) && (
            <p className="mt-1 text-mobile-label text-neutral-600 break-words">{item.lastError}</p>
          )}
        </>
      )}
      {deadEndConflict && (
        <p className="mt-2 text-mobile-support text-neutral-700">
          {item.kind === DEPART_KIND ? 'Tell Traffic, then delete this copy.' : 'Changed elsewhere — delete this copy.'}
        </p>
      )}
    </>
  );
}

/** One queued write: what it is, where it goes, what happened last time, and two actions. */
export default function QueuedItemRow({ item, online, onRetry, onDiscard }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { label, target } = describeQueuedItem(item);
  const isPhoto = item.kind === 'mobile-photo';
  const discardLabel = isPhoto ? 'Delete' : 'Discard';
  const deadEndConflict = isDeadEndConflict(item);
  const liveClaim = useLiveClaim(item.claimedUntil);

  const handleRetryClick = () =>
    void runAction(() => onRetry(item.id), item.id, setBusy, setError, (result) => {
      const message = retryResultMessage(result);
      if (message) setError(message);
    });

  const handleDiscardClick = () => {
    if (window.confirm(confirmMessage(item.kind, label, target))) {
      void runAction(() => onDiscard(item.id), item.id, setBusy, setError);
    }
  };

  return (
    <li className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-mobile-body font-semibold text-[var(--color-charcoal)]">{label}</p>
          {target && <p className="break-words text-mobile-support text-neutral-600">{target}</p>}
          <p className="mt-1 text-mobile-label text-neutral-600">
            Queued {formatQueuedAt(item.createdAt)}
            {item.attempts ? ` · ${item.attempts} ${item.attempts === 1 ? 'attempt' : 'attempts'}` : ''}
          </p>
        </div>
        <RowStateBadge item={item} liveClaim={liveClaim} />
      </div>
      <RowNotes item={item} online={online} liveClaim={liveClaim} deadEndConflict={deadEndConflict} />
      <div className="mt-3 flex flex-wrap gap-2">
        {!deadEndConflict && (
          <Button
            size="md"
            variant="command"
            disabled={busy || !online || liveClaim}
            loading={busy}
            aria-label={actionAriaLabel(liveClaim ? 'Sending' : 'Retry', label, target)}
            onClick={handleRetryClick}
          >
            {liveClaim ? 'Sending…' : 'Retry now'}
          </Button>
        )}
        <Button
          size="md"
          variant="ghost"
          disabled={busy}
          loading={busy}
          aria-label={actionAriaLabel(discardLabel, label, target)}
          onClick={handleDiscardClick}
        >
          {discardLabel}
        </Button>
      </div>
      {error && <p className="mt-2 text-mobile-support text-[var(--color-danger)]">{error}</p>}
    </li>
  );
}
