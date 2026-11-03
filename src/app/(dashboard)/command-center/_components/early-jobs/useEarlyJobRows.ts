'use client';

import { useState } from 'react';
import { reasonRequired } from '@/lib/claims/earlyJobMachine';
import type { EarlyJobAction } from '@/lib/claims/earlyStart';
import { useEarlyJobAction, usePendingEarlyJobs, type EarlyJobItem } from '../../_lib/earlyJobs';

export interface PendingReason {
  item: EarlyJobItem;
  action: EarlyJobAction;
}

/**
 * Shared row wiring: which jobs are saving (every in-flight change, from any
 * component, via the mutation cache) and which change waits for a reason.
 */
export function useEarlyJobRows() {
  const mutation = useEarlyJobAction();
  const saving = usePendingEarlyJobs();
  const [pending, setPending] = useState<PendingReason | null>(null);
  const isBusy = (item: EarlyJobItem) => saving.has(item.jobId);
  return {
    pending,
    isBusy,
    act: (item: EarlyJobItem, action: EarlyJobAction) => {
      if (isBusy(item)) return;
      if (reasonRequired(item.state, action)) setPending({ item, action });
      else mutation.mutate({ item, action });
    },
    confirm: (note: string) => {
      if (pending) mutation.mutate({ ...pending, note });
      setPending(null);
    },
    cancel: () => setPending(null),
  };
}

export type EarlyJobRows = ReturnType<typeof useEarlyJobRows>;
