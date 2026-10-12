'use client';

import CaseHistory from '@/components/ui/case/CaseHistory';
import { useJobJourney } from '@/components/ui/case/useJobJourney';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';

/** Entries per page — the panel stays a fixed height instead of scrolling. */
const PAGE_SIZE = 5;

/**
 * Job Journey — everything that happened to a job (created, edits, moves,
 * attended, returned), newest first and paged, rendered by the shared
 * CaseHistory timeline. The surrounding panel supplies the heading.
 */
export default function JobJourneyTimeline({ jobId }: { jobId: string }) {
  const { events, loading, error, retry } = useJobJourney(jobId);
  // Older rows can still carry an email inside the sentence — show names.
  const people = usePeopleDirectory();
  const named = events.map((e) => ({
    ...e,
    title: people.text(e.title),
    detail: e.detail ? people.text(e.detail) : e.detail,
  }));
  return (
    <CaseHistory
      events={named}
      title="Job journey"
      showTitle={false}
      loading={loading}
      error={error}
      onRetry={retry}
      emptyText="No history yet. Changes to this job will appear here as they happen."
      pageSize={PAGE_SIZE}
    />
  );
}
