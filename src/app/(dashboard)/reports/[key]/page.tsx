'use client';

import { useParams } from 'next/navigation';
import EmptyState from '@/components/ui/EmptyState';
import StatStrip from '@/components/ui/stat/StatStrip';
import { kpiStripItems } from '../_lib/kpiStrip';
import Page from '@/components/ui/Page';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import BackToReports from '../_components/BackToReports';
import DateRangeBar from '../_components/DateRangeBar';
import DownloadExcelButton from '../_components/DownloadExcelButton';
import ReportDashboardBody from '../_components/ReportDashboardBody';
import ReportDashboardHeader from '../_components/ReportDashboardHeader';
import { currentMonth } from '../_lib/format';
import { useReportDashboardData } from '../_lib/useReportDashboardData';
import { useReportDownload } from '../_lib/useReportDownload';
import { useReportRange } from '../_lib/useReportRange';

export default function ReportDashboardPage() {
  const params = useParams<{ key: string }>();
  const reportKey = Array.isArray(params.key) ? params.key[0] : params.key;

  const permissions = useModulePermissions('reports');
  const canExport = permissions.canDo('export');

  const { from, to, rangeInvalid, setRange } = useReportRange();
  const { downloading, downloadError, download } = useReportDownload(reportKey, { from, to }, rangeInvalid);

  const dashboard = useReportDashboardData({
    reportKey,
    from,
    to,
    enabled: !rangeInvalid && permissions.canView,
  });

  if (permissions.loaded && !permissions.canView) {
    return (
      <Page>
        <EmptyState
          tone="error"
          title="You can't view reports"
          description="Ask an admin for the Reports module permission."
          action={<BackToReports />}
        />
      </Page>
    );
  }

  return (
    <Page className="space-y-4">
      <ReportDashboardHeader payload={dashboard.payload} loading={dashboard.isLoading} />
      {dashboard.hasAnyRows && <StatStrip items={kpiStripItems(dashboard.kpis)} />}

      <DateRangeBar
        from={from ?? ''}
        to={to ?? ''}
        onChange={setRange}
        onResetToMonth={() => setRange(currentMonth())}
        error={rangeInvalid ? 'Start date is after the end date.' : undefined}
        actions={
          <DownloadExcelButton
            canExport={canExport}
            downloading={downloading}
            rangeInvalid={rangeInvalid}
            onClick={download}
          />
        }
      />

      {downloadError && (
        <p role="alert" className="rounded-md border border-[var(--color-danger)] bg-surface-raised px-4 py-3 text-sm text-[var(--status-danger-fg)]">
          {downloadError}
        </p>
      )}

      <ReportDashboardBody {...dashboard} />
    </Page>
  );
}
