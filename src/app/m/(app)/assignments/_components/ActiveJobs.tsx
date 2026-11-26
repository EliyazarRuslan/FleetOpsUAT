'use client';

import { useMemo, useState, type ReactNode } from 'react';
import AssignmentCard from '@/components/mobile/AssignmentCard';
import EmptyState from '@/components/ui/EmptyState';
import type { QueueByJob } from '@/lib/mobile/jobQueueState';
import type { AssignmentCard as AssignmentCardType } from '@/lib/mobile/types';
import { cardQueueState } from '../_lib/cardQueue';
import {
  CONTINUE_REASON,
  NEXT_JOB_REASON,
  SEARCH_THRESHOLD,
  filterJobs,
  noMatchCopy,
  planJobs,
} from '../_lib/jobsView';

interface ActiveJobsProps {
  assignments: readonly AssignmentCardType[];
  byJob: QueueByJob;
}

function Section({ id, title, reason, children }: { id: string; title: string; reason?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <div>
        <h2 id={id} className="m-0 text-mobile-label font-semibold uppercase tracking-label text-neutral-600">
          {title}
        </h2>
        {reason && <p className="m-0 text-mobile-support text-neutral-600">{reason}</p>}
      </div>
      {children}
    </section>
  );
}

function CardList({ cards, byJob }: { cards: readonly AssignmentCardType[]; byJob: QueueByJob }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-3 md:grid md:grid-cols-2 md:items-start p-0">
      {cards.map((a) => (
        <li key={a.id}>
          <AssignmentCard assignment={a} queueState={cardQueueState(a, byJob)} />
        </li>
      ))}
    </ul>
  );
}

/**
 * Active tab: "Continue your visit" (a started visit) first, otherwise the
 * earliest-scheduled "Next up" job with the reason, then every other job.
 * A search box appears once the list is long.
 */
export default function ActiveJobs({ assignments, byJob }: ActiveJobsProps) {
  const [query, setQuery] = useState('');
  const plan = useMemo(() => planJobs(assignments), [assignments]);
  const lead = plan.continueVisit ?? plan.nextJob;
  const ordered = useMemo(() => (lead ? [lead, ...plan.rest] : plan.rest), [lead, plan.rest]);
  const matches = useMemo(() => filterJobs(ordered, query), [ordered, query]);
  const searching = query.trim() !== '';

  return (
    <div className="flex flex-col gap-5 px-4 py-3">
      {ordered.length > SEARCH_THRESHOLD && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search jobs"
          placeholder="Search plate, job no. or address"
          className="h-12 w-full rounded-md border border-neutral-300 bg-white px-4 text-mobile-body text-charcoal placeholder:text-neutral-500"
        />
      )}
      {searching ? (
        matches.length > 0 ? (
          <Section id="jobs-search" title={`${matches.length} matching ${matches.length === 1 ? 'job' : 'jobs'}`}>
            <CardList cards={matches} byJob={byJob} />
          </Section>
        ) : (
          <EmptyState compact {...noMatchCopy(query)} />
        )
      ) : (
        <>
          {plan.continueVisit && (
            <Section id="jobs-continue" title="Continue your visit" reason={CONTINUE_REASON}>
              <AssignmentCard
                assignment={plan.continueVisit}
                variant="continue"
                queueState={cardQueueState(plan.continueVisit, byJob)}
              />
            </Section>
          )}
          {plan.nextJob && (
            <Section id="jobs-next" title="Next up" reason={NEXT_JOB_REASON}>
              <AssignmentCard assignment={plan.nextJob} queueState={cardQueueState(plan.nextJob, byJob)} />
            </Section>
          )}
          {plan.rest.length > 0 && (
            <Section id="jobs-rest" title={`${lead ? 'Other jobs' : 'Jobs'} · ${plan.rest.length}`}>
              <CardList cards={plan.rest} byJob={byJob} />
            </Section>
          )}
        </>
      )}
    </div>
  );
}
