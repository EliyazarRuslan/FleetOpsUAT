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
  onRetry: (id: string) => Promise<void>;
  onDiscard: (id: string) => Promise<void>;
}

/** "30 Jul, 06:18" in Singapore time — see src/lib/sgTime.ts. */
function formatQueuedAt(ms: number): string {
  return fmtSgDateTime(new Date(ms));
}

/** One queued write: what it is, where it goes, what happened last time, and two actions. */
export default function QueuedItemRow({ item, online, onRetry, onDiscard }: Props) {
  const [busy, setBusy] = useState(false);
  const { label, target } = describeQueuedItem(item);
  const state = queuedItemState(item);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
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
        <p className="mt-2 rounded-md bg-[var(--color-surface)] px-2 py-1 text-2xs text-neutral-700">
          {item.lastStatus ? `HTTP ${item.lastStatus}: ` : ''}
          {item.lastError}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <Button
          size="sm"
          variant="command"
          disabled={busy || !online}
          loading={busy}
          onClick={() => void run(() => onRetry(item.id))}
        >
          Retry now
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Discard this ${label.toLowerCase()}? It will never be sent.`)) {
              void run(() => onDiscard(item.id));
            }
          }}
        >
          Discard
        </Button>
      </div>
    </li>
  );
}
