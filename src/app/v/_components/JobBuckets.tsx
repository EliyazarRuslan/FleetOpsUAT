'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { vendorApi } from '@/lib/vendorPortal/client';
import { BUCKET_EMPTY, BUCKET_LABEL, bucketCount } from '../_lib/jobPresentation';
import { VENDOR_BUCKETS, type VendorBucket, type VendorJobSummary, type VendorKpis } from '../_lib/types';
import JobCard, { JobCardSkeleton } from './JobCard';

const JOBS_PAGE_SIZE = 50;

const hrefFor = (bucket: VendorBucket, page = 1) =>
  page > 1 ? `/v?bucket=${bucket}&page=${page}` : `/v?bucket=${bucket}`;

interface JobBucketsProps {
  bucket: VendorBucket;
  page: number;
  kpis: VendorKpis | undefined;
}

export default function JobBuckets({ bucket, page, kpis }: JobBucketsProps) {
  const jobs = useQuery({
    queryKey: ['vendor', 'jobs', bucket, page],
    queryFn: ({ signal }) => vendorApi.list<VendorJobSummary>(`/api/vendor/jobs?bucket=${bucket}&page=${page}`, signal),
    // Keep the last page on screen while paging within a bucket — never across buckets.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[2] === bucket ? prev : undefined),
    refetchOnWindowFocus: 'always',
  });

  return (
    <section aria-labelledby="jobs-heading" className="flex flex-col gap-4">
      <h2 id="jobs-heading" className="sr-only">Jobs</h2>
      <BucketTabs active={bucket} kpis={kpis} />
      <JobList bucket={bucket} rows={jobs.data?.rows} isError={jobs.isError} />
      {jobs.data && <Pager bucket={bucket} page={page} total={jobs.data.total} />}
    </section>
  );
}

function BucketTabs({ active, kpis }: { active: VendorBucket; kpis: VendorKpis | undefined }) {
  return (
    <nav aria-label="Job buckets" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1 border-b-2 border-charcoal">
        {VENDOR_BUCKETS.map((b) => {
          const count = bucketCount(b, kpis);
          const current = b === active;
          return (
            <li key={b}>
              <Link
                href={hrefFor(b)}
                scroll={false}
                aria-current={current ? 'page' : undefined}
                className={
                  'flex h-11 items-center gap-2 rounded-t-md px-4 text-mobile-support font-semibold transition-colors duration-150 ' +
                  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ' +
                  (current
                    ? 'bg-charcoal text-cream'
                    : 'text-neutral-600 hover:bg-command-hover-bg hover:text-charcoal active:bg-command-active-bg')
                }
              >
                {BUCKET_LABEL[b]}
                {count !== null && (
                  <span
                    className={
                      'min-w-6 rounded-sm px-1.5 text-center font-mono text-mobile-label tabular-nums ' +
                      (current ? 'bg-primary text-charcoal' : 'bg-warm-border text-charcoal')
                    }
                  >
                    {count}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function JobList({ bucket, rows, isError }: { bucket: VendorBucket; rows: VendorJobSummary[] | undefined; isError: boolean }) {
  if (isError && !rows) {
    return (
      <p role="alert" className="rounded-lg border border-danger/40 bg-[var(--status-danger-bg)] px-4 py-3 text-mobile-support text-[var(--status-danger-fg)]">
        Jobs could not load. Check your connection — this list refreshes when you come back to the tab.
      </p>
    );
  }
  if (!rows) {
    return (
      <div aria-busy="true" className="flex flex-col gap-3">
        <p className="sr-only">Loading jobs</p>
        {[0, 1, 2].map((i) => <JobCardSkeleton key={i} />)}
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-neutral-400 px-5 py-8 text-center text-mobile-support text-neutral-600">
        {BUCKET_EMPTY[bucket]}
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((job) => (
        <li key={job.workshopJobId}>
          <JobCard job={job} bucket={bucket} />
        </li>
      ))}
    </ul>
  );
}

function Pager({ bucket, page, total }: { bucket: VendorBucket; page: number; total: number }) {
  const pages = Math.max(1, Math.ceil(total / JOBS_PAGE_SIZE));
  if (pages <= 1) return null;
  const first = (page - 1) * JOBS_PAGE_SIZE + 1;
  const last = Math.min(total, page * JOBS_PAGE_SIZE);
  const link = 'inline-flex h-11 items-center rounded-md border border-charcoal px-4 text-mobile-support font-semibold text-charcoal transition-colors hover:bg-command-hover-bg active:bg-command-active-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal';
  const off = 'inline-flex h-11 items-center rounded-md border border-warm-border px-4 text-mobile-support font-semibold text-neutral-500';
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3">
      {page > 1 ? <Link href={hrefFor(bucket, page - 1)} className={link}>← Prev</Link> : <span aria-disabled="true" className={off}>← Prev</span>}
      <p className="font-mono text-mobile-label tabular-nums text-neutral-600">
        {first}–{last} of {total}
      </p>
      {page < pages ? <Link href={hrefFor(bucket, page + 1)} className={link}>Next →</Link> : <span aria-disabled="true" className={off}>Next →</span>}
    </nav>
  );
}
