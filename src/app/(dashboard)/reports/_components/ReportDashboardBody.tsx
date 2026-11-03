import EmptyState from '@/components/ui/EmptyState';
import { CardSkeleton } from '@/components/ui/Skeleton';
import StatStrip from '@/components/ui/stat/StatStrip';
import BackToReports from './BackToReports';
import DashboardRenderer from './DashboardRenderer';
import DetailTable from './DetailTable';
import type { useReportDashboardData } from '../_lib/useReportDashboardData';
import { kpiStripItems } from '../_lib/kpiStrip';

type ReportDashboardBodyProps = ReturnType<typeof useReportDashboardData>;

/** Loading / error / empty / data states below the range bar. */
export default function ReportDashboardBody({ payload, viz, kpis, tableSheet, hasAnyRows, isLoading, isError, error }: ReportDashboardBodyProps) {
  return (
    <>
      {isLoading && !isError && <CardSkeleton count={3} />}

      {isError && (
        <EmptyState
          tone="error"
          title="Couldn't load this dashboard"
          description={error instanceof Error ? error.message : 'The report data endpoint did not respond.'}
          action={<BackToReports />}
        />
      )}

      {payload && !hasAnyRows && (
        <EmptyState
          title="Nothing in this date range"
          description="This report found no rows between the selected dates. Try a wider range."
        />
      )}

      {payload && hasAnyRows && (
        <>
          <StatStrip items={kpiStripItems(kpis)} />
          <DashboardRenderer viz={viz} sheets={payload.sheets} />
          {tableSheet && <DetailTable sheet={tableSheet} />}
        </>
      )}
    </>
  );
}
