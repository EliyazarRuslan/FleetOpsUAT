'use client';

import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { CardSkeleton } from '@/components/ui/Skeleton';
import ExportButton from '@/components/ui/ExportButton';
import { EXPORT_ITEMS, fetchAnalytics, type AnalyticsData } from './_lib/analytics';
import {
  BusinessKpis, FleetLinkLine, JobsByHourCard, JobsByStatusCard, JobsByTypeCard, JobsTrendCard, VehiclesByTypeCard,
} from './_components/AnalyticsSections';

const HEADER_DESCRIPTION = 'Job trends and business performance';

function AnalyticsLoading({ slow, onRetry }: { slow: boolean; onRetry: () => void }) {
  return (
    <Page>
      <PageHeader title="Analytics" description={HEADER_DESCRIPTION} />
      <CardSkeleton count={4} />
      {slow && (
        <div className="flex flex-col items-center gap-2 pt-4 text-center">
          <p className="text-sm text-neutral-500">Still loading…</p>
          <Button variant="command" size="sm" onClick={onRetry}>Retry</Button>
        </div>
      )}
    </Page>
  );
}

function AnalyticsBody({ analytics }: { analytics: AnalyticsData }) {
  return (
    <>
      <BusinessKpis data={analytics} />
      <FleetLinkLine />
      <JobsTrendCard points={analytics.jobsTrend} />
      <div className="grid gap-5 lg:grid-cols-2">
        <JobsByStatusCard rows={analytics.jobsByStatus} />
        <JobsByHourCard matrix={analytics.jobsByHour} />
        <JobsByTypeCard rows={analytics.jobsByType} />
        <VehiclesByTypeCard rows={analytics.vehiclesByType} />
      </div>
    </>
  );
}

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function AnalyticsPage() {
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['analytics'],
    queryFn: fetchAnalytics,
    retry: 1,
    retryDelay: 1000,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const analytics = data?.data;
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!isPending) {
      // Reset slow flag when fetch settles; pattern guarded by isPending dep.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSlow(false);
      return;
    }
    const t = window.setTimeout(() => setSlow(true), 12_000);
    return () => window.clearTimeout(t);
  }, [isPending]);

  if (isPending) return <AnalyticsLoading slow={slow} onRetry={() => refetch()} />;

  const retry = <Button variant="command" onClick={() => refetch()}>Retry</Button>;
  return (
    <Page>
      <PageHeader title="Analytics" description={HEADER_DESCRIPTION} actions={<ExportButton items={EXPORT_ITEMS} />} />
      {isError && (
        <EmptyState
          tone="error"
          title="Couldn't load analytics"
          description={error instanceof Error ? error.message : 'The analytics service returned an error.'}
          action={retry}
        />
      )}
      {!isError && !analytics && (
        <EmptyState title="No analytics data" description="The analytics service returned no data for this account." action={retry} />
      )}
      {!isError && analytics && <AnalyticsBody analytics={analytics} />}
    </Page>
  );
}
