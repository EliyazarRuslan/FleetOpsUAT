import StatStrip from '@/components/ui/stat/StatStrip';
import type { TrafficSummaryCounts } from './types';

interface TrafficSummaryProps {
  summary: TrafficSummaryCounts | undefined;
  isPending: boolean;
}

/** KPI strip — skeleton cards on first load; hidden when every count is zero (StatStrip). */
export default function TrafficSummary({ summary, isPending }: TrafficSummaryProps) {
  if (!summary && !isPending) return null;
  return (
    <StatStrip
      loading={!summary}
      items={[
        { label: 'Total jobs', value: summary?.totalJobs ?? 0 },
        { label: 'Active drivers', value: summary?.totalDrivers ?? 0 },
        { label: 'Completed', value: summary?.completedCount ?? 0, tone: 'success' },
        { label: 'Unassigned', value: summary?.unassignedCount ?? 0, tone: 'danger' },
      ]}
    />
  );
}
