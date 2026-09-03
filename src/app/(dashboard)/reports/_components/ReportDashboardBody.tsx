import EmptyState from '@/components/ui/EmptyState';
import { CardSkeleton } from '@/components/ui/Skeleton';
import BackToReports from './BackToReports';
import DashboardRenderer from './DashboardRenderer';
import DetailTable from './DetailTable';
import KpiBand from './KpiBand';
import type { useReportDashboardData } from '../_lib/useReportDashboardData';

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
          <KpiBand kpis={kpis} />
          <DashboardRenderer viz={viz} sheets={payload.sheets} />
          {tableSheet && <DetailTable sheet={tableSheet} />}
        </>
      )}
    </>
  );
}
