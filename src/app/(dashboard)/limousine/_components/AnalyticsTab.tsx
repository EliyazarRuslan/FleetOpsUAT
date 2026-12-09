'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { CardSkeleton } from '@/components/ui/Skeleton';
import Tabs from '@/components/ui/tabs';
import type { LimousineAnalyticsData } from '@/lib/limousineAnalytics';
import { readCheckedJson } from '../_lib/limoFetch';
import AnalyticsHoursReport from './AnalyticsHoursReport';
import MonthToDateReport from './MonthToDateReport';
import { useHoursReportSettings } from './useHoursReportSettings';

type AnalyticsResponse = { success: boolean; data?: LimousineAnalyticsData; error?: string };
type ReportTab = 'mtd' | 'drivers' | 'cars';

const REPORT_TABS: { id: ReportTab; label: string }[] = [
  { id: 'mtd', label: 'Month-To-Date' },
  { id: 'drivers', label: 'Driver Hours' },
  { id: 'cars', label: 'Car Hours' },
];

function ReportTabs({ value, onChange }: { value: ReportTab; onChange: (tab: ReportTab) => void }) {
  return (
    <Tabs items={REPORT_TABS} value={value} onChange={onChange} ariaLabel="Analytics reports" />
  );
}

async function fetchAnalytics(): Promise<AnalyticsResponse> {
  const response = await fetch('/api/limousine/analytics');
  const body = await readCheckedJson<AnalyticsResponse>(response, `Request failed (${response.status})`);
  if (!body.success || !body.data) throw new Error(body.error ?? `Request failed (${response.status})`);
  return body;
}

export default function AnalyticsTab() {
  const [reportTab, setReportTab] = useState<ReportTab>('mtd');
  const settings = useHoursReportSettings();
  const query = useQuery<AnalyticsResponse>({
    queryKey: ['limousine-analytics'],
    queryFn: fetchAnalytics,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    enabled: reportTab !== 'mtd',
  });
  const reportTabs = <ReportTabs value={reportTab} onChange={setReportTab} />;

  if (reportTab === 'mtd') {
    return (
      <section role="tabpanel" className="space-y-4" aria-label="Limousine analytics">
        {reportTabs}
        <MonthToDateReport />
      </section>
    );
  }

  if (query.isPending) return <div className="space-y-4"><CardSkeleton count={2} /></div>;
  if (query.isError) {
    return <EmptyState tone="error" title="Couldn't load limousine analytics" description={query.error.message} action={<Button variant="secondary" onClick={() => query.refetch()}>Retry</Button>} />;
  }
  if (!query.data.data) return <EmptyState title="No analytics data" description="The analytics service returned no report data." />;

  return <AnalyticsHoursReport report={reportTab} data={query.data.data} settings={settings} reportTabs={reportTabs} />;
}
