'use client';

import { useEffect, useEffectEvent, useState } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * `/command-center?date=…&job=<id>` (SLA banner links): open that job's row.
 * The row state is adjusted during render (no setState-in-effect); the one
 * effect only syncs the persisted planner view, an external store.
 */
export function useJobDeepLink(openJob: (id: string) => void, showTable: () => void) {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  const job = searchParams.get('job');
  const [seenJob, setSeenJob] = useState<string | null>(null);
  if (job !== seenJob) {
    setSeenJob(job);
    if (job) openJob(job);
  }
  const onLinked = useEffectEvent(showTable);
  useEffect(() => {
    if (job) onLinked();
  }, [job]);
}
