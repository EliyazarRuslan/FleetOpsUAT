'use client';

import { useQuery } from '@tanstack/react-query';
import { fromJourney, type CaseHistoryEvent, type JourneyEventInput } from './historyEvents';

interface JourneyResponse {
  success: boolean;
  data?: { events: JourneyEventInput[] };
  error?: string;
}

/**
 * Journey of a detailing job (GET /api/detailing/journey) as CaseHistory
 * events. Shares the ['job-journey', id] cache with the board's
 * JobJourneyTimeline. Pass null to skip (case with no source job).
 */
export function useJobJourney(jobId: string | null | undefined) {
  const query = useQuery<JourneyResponse>({
    queryKey: ['job-journey', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/journey?id=${encodeURIComponent(jobId ?? '')}`);
      if (!res.ok) throw new Error('Could not load the job journey.');
      return res.json();
    },
    enabled: Boolean(jobId),
    staleTime: 30_000,
  });
  const events: CaseHistoryEvent[] = fromJourney(query.data?.data?.events ?? []);
  return {
    events,
    loading: query.isLoading,
    error: query.isError ? 'Could not load the job journey.' : null,
    retry: () => void query.refetch(),
  };
}
