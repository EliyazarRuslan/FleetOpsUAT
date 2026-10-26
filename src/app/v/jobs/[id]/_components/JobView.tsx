'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { VendorApiError, vendorApi } from '@/lib/vendorPortal/client';
import type { VendorJobDetail } from '../../../_lib/types';
import { useVendorGate } from '../../../_lib/useVendorGate';
import CcrNotes from './CcrNotes';
import PhotoStrip from './PhotoStrip';
import { jobStateOf } from '../_lib/jobState';
import JobQuotes from './JobQuotes';
import Timeline from './Timeline';
import VehiclePanel from './VehiclePanel';

const BACK =
  'inline-flex h-11 items-center gap-2 rounded-md px-2 text-mobile-support font-semibold text-neutral-600 ' +
  'transition-colors hover:bg-command-hover-bg hover:text-charcoal active:bg-command-active-bg ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal';

const PENDING_POLL_MS = 30_000;

const hasPendingQuote = (job: VendorJobDetail | undefined) => job?.quotations.some((q) => q.status === 'PENDING') ?? false;

export default function JobView({ id }: { id: string }) {
  const session = useVendorGate();
  const job = useQuery({
    queryKey: ['vendor', 'job', id],
    queryFn: ({ signal }) => vendorApi.get<VendorJobDetail>(`/api/vendor/jobs/${encodeURIComponent(id)}`, signal),
    enabled: session.status === 'ready',
    // Poll while Goldbell is deciding a quote; always re-check when the vendor comes back to the tab.
    refetchInterval: (query) => (hasPendingQuote(query.state.data) ? PENDING_POLL_MS : false),
    refetchOnWindowFocus: 'always',
  });

  if (job.error instanceof VendorApiError && job.error.status === 404) return <JobUnavailable />;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-8">
      <Link href="/v" className={`${BACK} self-start`}>
        <span aria-hidden>←</span> All jobs
      </Link>
      {job.isError && !job.data ? (
        <p role="alert" className="rounded-md border border-danger/40 bg-[var(--status-danger-bg)] px-4 py-3 text-mobile-support text-[var(--status-danger-fg)]">
          This job could not load. Check your connection and try again.
        </p>
      ) : job.data ? (
        <JobBody id={id} job={job.data} />
      ) : (
        <JobSkeleton />
      )}
    </div>
  );
}

function JobBody({ id, job }: { id: string; job: VendorJobDetail }) {
  const { original } = jobStateOf(job);
  return (
    <>
      <VehiclePanel job={job} quotation={original} />
      {/* Full width: the editor needs the room for its line grid + side totals card. */}
      <JobQuotes jobId={id} job={job} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <CcrNotes job={job} />
          <PhotoStrip photos={job.photos} />
        </div>
        <div className="lg:sticky lg:top-6 lg:self-start">
          <Timeline entries={job.timeline} />
        </div>
      </div>
    </>
  );
}

function JobSkeleton() {
  const block = 'animate-pulse rounded-lg bg-warm-border motion-reduce:animate-none';
  return (
    <div aria-busy="true" className="flex flex-col gap-5">
      <p className="sr-only">Loading job</p>
      <div aria-hidden className={`${block} h-36`} />
      <div aria-hidden className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className={`${block} h-80`} />
        <div className={`${block} h-64`} />
      </div>
    </div>
  );
}

/** Same copy whether the job does not exist or belongs to another vendor. */
export function JobUnavailable() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-start justify-center gap-4 px-4 py-16">
      <p className="text-mobile-label font-semibold uppercase tracking-eyebrow text-primary-accessible">Not found</p>
      <h1 className="font-display text-3xl font-medium text-charcoal">This job isn&apos;t available</h1>
      <p className="text-mobile-body text-neutral-600">
        It may have been closed, reassigned, or the link is incomplete. Your current jobs are on the home page.
      </p>
      <Link
        href="/v"
        className="inline-flex h-12 items-center gap-2 rounded-md bg-primary px-5 text-mobile-body font-semibold text-charcoal transition-colors hover:bg-primary-dark active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
      >
        Back to your jobs <span aria-hidden>→</span>
      </Link>
    </div>
  );
}
