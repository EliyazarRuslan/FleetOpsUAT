'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import SearchInput from '@/components/ui/SearchInput';
import { CardSkeleton } from '@/components/ui/Skeleton';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import DateRangeBar from './_components/DateRangeBar';
import ReportCatalog from './_components/ReportCatalog';
import { currentMonth } from './_lib/format';
import { downloadReportWorkbook, rangeQuery } from './_lib/downloadReport';
import { NO_EXPORT_RIGHT, readReports, type RegistryResponse, type ReportMeta } from './_lib/reportCatalog';

function useReportRegistry() {
  return useQuery<RegistryResponse>({
    queryKey: ['reports-registry'],
    queryFn: async () => {
      const response = await fetch('/api/reports');
      if (!response.ok) throw new Error('Failed to load reports');
      return response.json();
    },
    staleTime: 5 * 60_000,
  });
}

export default function ReportsPage() {
  const [range, setRange] = useState(currentMonth);
  const [query, setQuery] = useState('');
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const permissions = useModulePermissions('reports');
  const canExport = permissions.canDo('export');
  const rangeInvalid = range.from > range.to;

  const { data, isLoading, isError } = useReportRegistry();
  const reports = useMemo(() => readReports(data), [data]);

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

  const ready = !isLoading && !isError;

  return (
    <Page>
      <PageHeader title="Reports" description="Open a report's dashboard or download it as Excel for the selected dates." />

      <DateRangeBar
        from={range.from}
        to={range.to}
        onChange={setRange}
        onResetToMonth={() => setRange(currentMonth())}
        error={rangeInvalid ? 'Start date is after the end date.' : undefined}
        actions={
          <SearchInput
            inputSize="md"
            className="w-full sm:w-64"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search reports"
            aria-label="Search reports by name"
          />
        }
      />

      {downloadError && (
        <p role="alert" className="rounded-md border border-[var(--color-danger)] bg-surface-raised px-4 py-3 text-sm text-[var(--status-danger-fg)]">
          {downloadError}
        </p>
      )}

      {isLoading && <CardSkeleton count={2} />}

      {isError && (
        <EmptyState
          tone="error"
          title="Couldn't load the report list"
          description="The reports registry didn't respond. Refresh the page to try again."
        />
      )}

      {ready && reports.length === 0 && (
        <EmptyState title="No reports available" description="Nothing is registered for your role yet." />
      )}

      {ready && reports.length > 0 && (
        <ReportCatalog
          reports={reports}
          query={query}
          onClearQuery={() => setQuery('')}
          downloadingKey={downloadingKey}
          disabled={!canExport || rangeInvalid}
          disabledReason={canExport ? 'Fix the date range first.' : NO_EXPORT_RIGHT}
          onDownload={download}
          dashboardHref={dashboardHref}
        />
      )}
    </Page>
  );
}
