'use client';

import { useCallback, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { EMPTY_COMPLETED_FILTER, type CompletedFilter } from '@/lib/mobile/completedFilter';
import { completedRoute, type CompletedSegment } from '@/lib/mobile/routes';
import CompletedJobs from './_components/CompletedJobs';
import CompletedRecoveries from './_components/CompletedRecoveries';

/** `?tab=recovery` opens Recovery; anything else (or nothing) opens Jobs. */
function segmentOf(param: string | null): CompletedSegment {
  return param === 'recovery' ? 'recovery' : 'jobs';
}

/**
 * Completed jobs — finished work, reached from the More sheet so the Jobs and
 * Recovery screens show active work only.
 *
 *  - Jobs: finished visits, searchable, grouped per day
 *  - Recovery: recoveries finished in the last 60 days
 *
 * The open segment lives in the URL (`?tab=jobs|recovery`) so a link can land
 * on either one; only the open segment's feed is fetched.
 */
export default function CompletedPage() {
  const router = useRouter();
  const segment = segmentOf(useSearchParams().get('tab'));
  // Jobs search + day filter — held here so it survives a look at Recovery.
  const [filter, setFilter] = useState<CompletedFilter>(EMPTY_COMPLETED_FILTER);

  const showSegment = useCallback(
    (next: CompletedSegment) => router.replace(completedRoute(next)),
    [router],
  );

  return segment === 'recovery' ? (
    <CompletedRecoveries onSegment={showSegment} />
  ) : (
    <CompletedJobs filter={filter} onFilter={setFilter} onSegment={showSegment} />
  );
}
