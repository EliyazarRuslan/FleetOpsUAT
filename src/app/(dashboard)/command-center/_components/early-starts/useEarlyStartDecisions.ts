'use client';

import { useState } from 'react';
import { useDecideEarlyStart, type EarlyStartItem } from '../../_lib/earlyStarts';

/** Shared row wiring: which row is saving, and the decline dialog's target. */
export function useEarlyStartDecisions() {
  const decide = useDecideEarlyStart();
  const [declining, setDeclining] = useState<EarlyStartItem | null>(null);
  const busyKey = decide.isPending ? decide.variables?.item.key : undefined;
  return {
    declining,
    isBusy: (item: EarlyStartItem) => busyKey === item.key,
    authorize: (item: EarlyStartItem) => decide.mutate({ item, decision: 'AUTHORIZED' }),
    askDecline: setDeclining,
    confirmDecline: (note: string) => {
      if (declining) decide.mutate({ item: declining, decision: 'DECLINED', note });
      setDeclining(null);
    },
    cancelDecline: () => setDeclining(null),
  };
}
