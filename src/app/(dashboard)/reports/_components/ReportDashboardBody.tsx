import QueryState from '@/components/ui/QueryState';
import { CardSkeleton } from '@/components/ui/Skeleton';
import DashboardRenderer from './DashboardRenderer';
import DetailTable from './DetailTable';
import type { useReportDashboardData } from '../_lib/useReportDashboardData';

type ReportDashboardBodyProps = ReturnType<typeof useReportDashboardData>;

/** Loading / error / empty / data states below the range bar. */
export default function ReportDashboardBody({
  payload, viz, tableSheet, hasAnyRows, isLoading, isError, error, refetch,
}: ReportDashboardBodyProps) {
  return (
    <QueryState
      query={{ isPending: isLoading, isError, error, refetch }}
      what="this dashboard"
      hasData={hasAnyRows}
      skeleton={<CardSkeleton count={3} />}
      isEmpty={Boolean(payload) && !hasAnyRows}
      empty={{
        title: 'Nothing in this date range',
        description: 'Try a wider date range to find matching rows.',
      }}
    >
      {payload && <DashboardRenderer viz={viz} sheets={payload.sheets} />}
      {tableSheet && <DetailTable sheet={tableSheet} />}
    </QueryState>
  );
}
