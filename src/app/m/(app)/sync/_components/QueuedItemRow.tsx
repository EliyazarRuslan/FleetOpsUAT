'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { fmtSgDateTime } from '@/lib/sgTime';
import type { QueuedItem } from '@/lib/offline/queue';
import { describeQueuedItem, queuedItemState } from '@/lib/offline/queueDescribe';

const STATE_LABEL = { waiting: 'Waiting', retrying: 'Retrying', failed: 'Needs attention' } as const;
const STATE_TONE = { waiting: 'info', retrying: 'warning', failed: 'danger' } as const;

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

/** Plain-English translation of the last replay attempt — the item's own `lastError` wins when it is already human text; otherwise falls back to a status map. */
function describeFailure(item: QueuedItem): string {
  const status = item.lastStatus;
  const raw = item.lastError ?? '';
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
 */
function isDeadEndConflict(item: QueuedItem): boolean {
  return Boolean(item.failed) && item.lastStatus === 409 && Boolean(item.conflictOn409);
}

/** One queued write: what it is, where it goes, what happened last time, and two actions. */
export default function QueuedItemRow({ item, online, onRetry, onDiscard }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { label, target } = describeQueuedItem(item);
  const state = queuedItemState(item);
  const isPhoto = item.kind === 'mobile-photo';
  const discardLabel = isPhoto ? 'Delete' : 'Discard';
  const deadEndConflict = isDeadEndConflict(item);

  const run = async (fn: () => Promise<unknown>, onResult?: (result: unknown) => void) => {
    setBusy(true);
    setError(null);
    try {
      const result = await fn();
      onResult?.(result);
    } catch (err) {
      console.error('[sync] action failed', item.id, err);
      setError('Could not complete — try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--color-charcoal)]">{label}</p>
          {target && <p className="truncate text-xs text-neutral-600">{target}</p>}
          <p className="mt-1 text-2xs text-neutral-500">
            Queued {formatQueuedAt(item.createdAt)}
            {item.attempts ? ` · ${item.attempts} ${item.attempts === 1 ? 'attempt' : 'attempts'}` : ''}
          </p>
        </div>
        <StatusBadge tone={STATE_TONE[state]} size="sm">
          {STATE_LABEL[state]}
        </StatusBadge>
      </div>
      {item.lastError && (
        <>
          <p className="mt-2 rounded-md bg-[var(--color-surface)] px-2 py-1 text-2xs text-neutral-700">
            {describeFailure(item)}
          </p>
          {hasMeaningfulDetail(item) && (
            <p className="mt-1 text-2xs text-neutral-500 break-words">{item.lastError}</p>
          )}
        </>
      )}
      {deadEndConflict && (
        <p className="mt-2 text-2xs text-neutral-500">Changed elsewhere — delete this copy.</p>
      )}
      <div className="mt-3 flex gap-2">
        {!deadEndConflict && (
          <Button
            size="sm"
            variant="command"
            disabled={busy || !online}
            loading={busy}
            aria-label={`Retry ${label}${target ? ` — ${target}` : ''}`}
            onClick={() =>
              void run(
                () => onRetry(item.id),
                (result) => {
                  if (stillFailing(result)) setError('Still failing');
                },
              )
            }
          >
            Retry now
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          loading={busy}
          aria-label={`${discardLabel} ${label}${target ? ` — ${target}` : ''}`}
          onClick={() => {
            if (window.confirm(confirmMessage(item.kind, label, target))) {
              void run(() => onDiscard(item.id));
            }
          }}
        >
          {discardLabel}
        </Button>
      </div>
      {error && <p className="mt-2 text-2xs text-[var(--color-danger)]">{error}</p>}
    </li>
  );
}
