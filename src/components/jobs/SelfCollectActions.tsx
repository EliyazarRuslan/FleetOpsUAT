'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';

interface SelfCollectActionsProps {
  jobId: string;
  status: string;
  isSelfCollect: boolean;
  selfCollectReadyAt: string | null;
  selfCollectedAt: string | null;
  onChange?: () => void;
}

function formatDate(value: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Singapore',
  });
}

async function postAction(jobId: string, action: 'ready' | 'picked'): Promise<void> {
  const res = await fetch(`/api/jobs/${jobId}/self-collect/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    let errBody: { error?: string } = {};
    try {
      errBody = (await res.json()) as { error?: string };
    } catch {
      // ignore parse failure; use status fallback
    }
    throw new Error(errBody.error ?? `HTTP ${res.status}`);
  }
  let body: { success?: boolean; error?: string } = {};
  try {
    body = (await res.json()) as { success?: boolean; error?: string };
  } catch {
    // ignore parse failure; fall through to status check
  }
  if (!body.success) {
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
}

/**
 * Renders self-collect lifecycle controls for a single job.
 *
 * State machine:
 *   1. `isSelfCollect=false` AND status in {PENDING, IN_PROGRESS}
 *        → "Mark Ready for Self-Collect"
 *   2. `isSelfCollect=true` AND `selfCollectReadyAt` AND no `selfCollectedAt`
 *        → "Customer Picked Up"
 *   3. `selfCollectedAt` set
 *        → muted "Picked up at <date>" line
 */
export default function SelfCollectActions({
  jobId,
  status,
  isSelfCollect,
  selfCollectReadyAt,
  selfCollectedAt,
  onChange,
}: SelfCollectActionsProps) {
  const [pending, setPending] = useState<null | 'ready' | 'picked'>(null);

  const handleClick = async (action: 'ready' | 'picked'): Promise<void> => {
    setPending(action);
    try {
      await postAction(jobId, action);
      toast.success(
        action === 'ready' ? 'Marked ready for self-collect' : 'Marked as picked up',
      );
      onChange?.();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Action failed';
      toast.error(message);
    } finally {
      setPending(null);
    }
  };

  if (selfCollectedAt) {
    return (
      <span className="text-xs text-neutral-500">
        Picked up at {formatDate(selfCollectedAt)}
      </span>
    );
  }

  if (isSelfCollect && selfCollectReadyAt) {
    return (
      <Button
        size="compact"
        variant="primary"
        onClick={() => handleClick('picked')}
        loading={pending === 'picked'}
        disabled={pending !== null}
      >
        Customer Picked Up
      </Button>
    );
  }

  if (!isSelfCollect && (status === 'PENDING' || status === 'IN_PROGRESS')) {
    return (
      <Button
        size="compact"
        variant="command"
        onClick={() => handleClick('ready')}
        loading={pending === 'ready'}
        disabled={pending !== null}
      >
        Mark Ready for Self-Collect
      </Button>
    );
  }

  return null;
}
