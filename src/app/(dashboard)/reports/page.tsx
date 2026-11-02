'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import { CardSkeleton } from '@/components/ui/Skeleton';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import DateRangeBar from './_components/DateRangeBar';
import ReportGroup from './_components/ReportGroup';
import type { ReportMeta } from './_components/ReportRow';
import { currentMonth, fmtRangeLabel } from './_lib/format';
import { downloadReportWorkbook, rangeQuery } from './_lib/downloadReport';

/**
 * The registry answers either with the app's { success, data: { reports } }
 * envelope or with a bare { data: [...] } list. Accept both so the page isn't
 * coupled to which shape the API settles on.
 */
type RegistryResponse =
  | { success?: boolean; data?: { reports?: ReportMeta[]; defaultRange?: { from: string; to: string } }; error?: string }
  | { data?: ReportMeta[] };

function readReports(response: RegistryResponse | undefined): ReportMeta[] {
  const payload = response?.data;
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.reports)) return payload.reports;
  return [];
}

const NO_EXPORT_RIGHT = 'Your role cannot download reports — ask an admin for the Reports export permission.';

export default function ReportsPage() {
  const [range, setRange] = useState(currentMonth);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const permissions = useModulePermissions('reports');
  const canExport = permissions.canDo('export');
  const rangeInvalid = range.from > range.to;

  const { data, isLoading, isError } = useQuery<RegistryResponse>({
    queryKey: ['reports-registry'],
    queryFn: async () => {
      const response = await fetch('/api/reports');
      if (!response.ok) throw new Error('Failed to load reports');
      return response.json();
    },
    staleTime: 5 * 60_000,
  });

  const reports = useMemo(() => readReports(data), [data]);
  const management = useMemo(() => reports.filter((report) => report.group === 'management'), [reports]);
  const manager = useMemo(() => reports.filter((report) => report.group === 'manager'), [reports]);

  async function download(report: ReportMeta) {
    if (rangeInvalid) return;
    setDownloadingKey(report.key);
    setDownloadError(null);
    try {
      await downloadReportWorkbook(report.key, range);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : 'Download failed');
    } finally {
      setDownloadingKey(null);
    }
  }

  // The dashboard carries the same window the list is showing, so switching
  // views never silently changes the range under the reader.
  const dashboardHref = (report: ReportMeta): string | undefined =>
    report.hasDashboard && !rangeInvalid ? `/reports/${report.key}?${rangeQuery(range)}` : undefined;

  return (
    <div className="page-container animate-fade-in space-y-5">
      <PageHeader
        eyebrow="Admin"
        title="Reports"
        description={
          <>
            Open a report as an interactive dashboard, or take the workbook. Both read the planner,
            the incentive ledger and the failure log over{' '}
            <span className="font-medium text-ink">{fmtRangeLabel(range.from, range.to)}</span>,
            except today&apos;s board which always reads live.
          </>
        }
      />

      <DateRangeBar
        from={range.from}
        to={range.to}
        onChange={setRange}
        onResetToMonth={() => setRange(currentMonth())}
        error={rangeInvalid ? 'Start date is after the end date.' : undefined}
      />

      {downloadError && (
        <p role="alert" className="rounded-lg border border-[var(--color-danger)] bg-surface-raised px-4 py-3 text-sm text-[var(--status-danger-fg)]">
          {downloadError}
        </p>
      )}

      {isLoading && (
        <CardSkeleton count={2} />
      )}

      {isError && (
        <EmptyState
          tone="error"
          title="Couldn't load the report list"
          description="The reports registry didn't respond. Refresh the page to try again."
        />
      )}

      {!isLoading && !isError && reports.length === 0 && (
        <EmptyState title="No reports available" description="Nothing is registered for your role yet." />
      )}

      {management.length > 0 && (
        <ReportGroup
          eyebrow="Group one"
          title="Higher Management"
          blurb="Volume, throughput, fleet load and spend — the numbers that answer how the operation is trending."
          reports={management}
          downloadingKey={downloadingKey}
          disabled={!canExport || rangeInvalid}
          disabledReason={canExport ? 'Fix the date range first.' : NO_EXPORT_RIGHT}
          onDownload={download}
          dashboardHref={dashboardHref}
        />
      )}

      {manager.length > 0 && (
        <ReportGroup
          eyebrow="Group two"
          title="Direct Manager"
          blurb="Today's board, driver workload and the exception queues — the numbers you act on this week."
          reports={manager}
          downloadingKey={downloadingKey}
          disabled={!canExport || rangeInvalid}
          disabledReason={canExport ? 'Fix the date range first.' : NO_EXPORT_RIGHT}
          onDownload={download}
          dashboardHref={dashboardHref}
        />
      )}
    </div>
  );
}
