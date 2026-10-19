'use client';

import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { vendorApi } from '@/lib/vendorPortal/client';
import { parseBucket, parsePage } from '../_lib/jobPresentation';
import type { VendorKpis } from '../_lib/types';
import { useVendorGate } from '../_lib/useVendorGate';
import JobBuckets from './JobBuckets';
import KpiStrip from './KpiStrip';

const vendorKpisKey = ['vendor', 'kpis'] as const;

/** Vendor home: KPI ledger + bucketed job list. Bucket and page live in the URL. */
export default function VendorHome() {
  const session = useVendorGate();
  const params = useSearchParams();
  const bucket = parseBucket(params.get('bucket'));
  const page = parsePage(params.get('page'));
  const ready = session.status === 'ready';

  const kpis = useQuery({
    queryKey: vendorKpisKey,
    queryFn: ({ signal }) => vendorApi.get<VendorKpis>('/api/vendor/kpis', signal),
    enabled: ready,
    refetchOnWindowFocus: 'always',
  });

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <HomeHeading vendorName={session.me?.vendorName ?? null} />
      <KpiStrip kpis={kpis.data} />
      {ready ? <JobBuckets bucket={bucket} page={page} kpis={kpis.data} /> : <HomeListSkeleton />}
    </div>
  );
}

function HomeHeading({ vendorName }: { vendorName: string | null }) {
  return (
    <div>
      <p className="text-mobile-label font-semibold uppercase tracking-eyebrow text-primary-accessible">Your jobs</p>
      <h1 className="mt-1 font-display text-3xl font-medium leading-tight text-charcoal sm:text-4xl">
        {vendorName ?? 'Workshop ledger'}
      </h1>
    </div>
  );
}

/** Stand-in for the tabs + list while the session resolves. */
export function HomeListSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-4">
      <div className="h-11 border-b-2 border-charcoal" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-40 animate-pulse rounded-lg border border-warm-border bg-surface-raised motion-reduce:animate-none sm:h-24" />
      ))}
    </div>
  );
}

/** Suspense fallback for the whole home (useSearchParams needs a boundary). */
export function VendorHomeFallback() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <div className="h-14" />
      <KpiStrip kpis={undefined} />
      <HomeListSkeleton />
    </div>
  );
}
