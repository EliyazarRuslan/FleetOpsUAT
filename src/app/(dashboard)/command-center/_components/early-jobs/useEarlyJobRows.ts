'use client';

import { useState } from 'react';
import { reasonRequired } from '@/lib/claims/earlyJobMachine';
import type { EarlyJobAction } from '@/lib/claims/earlyStart';
import { useEarlyJobAction, type EarlyJobItem } from '../../_lib/earlyJobs';

export interface PendingReason {
  item: EarlyJobItem;
  action: EarlyJobAction;
}

/** Shared row wiring: which job is saving, and which change waits for a reason. */
export function useEarlyJobRows() {
  const mutation = useEarlyJobAction();
  const [pending, setPending] = useState<PendingReason | null>(null);
  const busyJob = mutation.isPending ? mutation.variables?.item.jobId : undefined;
  return {
    pending,
    isBusy: (item: EarlyJobItem) => busyJob === item.jobId,
    act: (item: EarlyJobItem, action: EarlyJobAction) => {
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
