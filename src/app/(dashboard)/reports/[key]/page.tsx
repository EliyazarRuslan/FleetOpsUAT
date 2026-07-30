'use client';

import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';
import { CardSkeleton } from '@/components/ui/Skeleton';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import DateRangeBar from '../_components/DateRangeBar';
import DashboardRenderer from '../_components/DashboardRenderer';
import DetailTable from '../_components/DetailTable';
import KpiBand from '../_components/KpiBand';
import { currentMonth, fmtRangeLabel } from '../_lib/format';
import { downloadReportWorkbook } from '../_lib/downloadReport';
import { computeKpi } from '../_lib/vizSeries';
import type { ApiEnvelope, ReportDataPayload, ReportDataResponse, ReportViz } from '../_lib/vizTypes';

const GROUP_EYEBROW: Record<ReportDataPayload['group'], string> = {
  management: 'Higher Management',
  manager: 'Direct Manager',
};

const NO_EXPORT_RIGHT = 'Your role cannot download reports — ask an admin for the Reports export permission.';

export default function ReportDashboardPage() {
  // Web API method bindings need `this`; destructuring would throw at runtime.
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();
  const params = useParams<{ key: string }>();
  const reportKey = Array.isArray(params.key) ? params.key[0] : params.key;

  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const permissions = useModulePermissions('reports');
  const canExport = permissions.canDo('export');

  // The range lives in the URL so a dashboard is shareable. When someone lands
  // here without one, use the current month in memory — no redirect; the URL
  // gains explicit dates only once the reader changes the range.
  const urlFrom = searchParams.get('from');
  const urlTo = searchParams.get('to');
  const defaultMonth = useMemo(() => currentMonth(), []);
  const from = urlFrom && urlTo ? urlFrom : defaultMonth.from;
  const to = urlFrom && urlTo ? urlTo : defaultMonth.to;

  const setRange = useCallback(
    (next: { from: string; to: string }) => {
      router.replace(`?${new URLSearchParams(next)}`, { scroll: false });
    },
    [router],
  );

  const rangeInvalid = from > to;

  const { data, isLoading, isError, error } = useQuery<ReportDataResponse | ApiEnvelope<ReportDataPayload>>({
    queryKey: ['report-dashboard', reportKey, from, to],
    queryFn: async () => {
      const query = new URLSearchParams({ from, to });
      const response = await fetch(`/api/reports/${reportKey}/data?${query}`);
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error((body as { error?: string } | null)?.error ?? `Couldn't load this report (${response.status})`);
      }
      return response.json();
    },
    enabled: !rangeInvalid && permissions.canView,
    staleTime: 60_000,
  });

  // The route puts the payload's fields at the top level beside `success`. The
  // nested-envelope branch is a boundary guard, not an expected shape.
  const payload = useMemo<ReportDataPayload | null>(() => {
    if (!data) return null;
    if ('sheets' in data) return data;
    return data.success ? data.data ?? null : null;
  }, [data]);

  // A report can ship a null viz, or a viz with no charts and no tableSheet
  // (two of the registry's reports have `charts: []`). In every such case fall
  // back to showing the first sheet as a table, so the page is never blank.
  const viz = useMemo<ReportViz>(() => {
    const first = payload?.sheets[0]?.name;
    if (!payload?.viz) return { kpis: [], charts: [], tableSheet: first };
    return payload.viz.tableSheet ? payload.viz : { ...payload.viz, tableSheet: first };
  }, [payload]);

  const kpis = useMemo(
    () => (payload ? (viz.kpis ?? []).map((kpi) => computeKpi(kpi, payload.sheets)) : []),
    [payload, viz],
  );

  const tableSheet = useMemo(() => {
    if (!payload || !viz.tableSheet) return null;
    return payload.sheets.find((sheet) => sheet.name === viz.tableSheet) ?? null;
  }, [payload, viz]);

  const hasAnyRows = payload?.sheets.some((sheet) => sheet.rows.length > 0) ?? false;

  async function download() {
    if (rangeInvalid) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadReportWorkbook(reportKey, { from, to });
    } catch (caught) {
      setDownloadError(caught instanceof Error ? caught.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  }

  if (permissions.loaded && !permissions.canView) {
    return (
      <div className="page-container animate-fade-in">
        <EmptyState
          tone="error"
          title="You can't view reports"
          description="Ask an admin for the Reports module permission."
          action={<BackToReports />}
        />
      </div>
    );
  }

  return (
    <div className="page-container animate-fade-in space-y-5">
      <div>
        <BackToReports />
        <PageHeader
          className="mt-2"
          eyebrow={payload ? GROUP_EYEBROW[payload.group] : 'Report'}
          title={payload?.label ?? 'Report dashboard'}
          description={
            payload ? (
              <>
                {payload.description} Figures cover{' '}
                <span className="font-medium text-charcoal">{fmtRangeLabel(payload.from, payload.to)}</span>.
              </>
            ) : (
              'Loading this report…'
            )
          }
        />
      </div>

      <DateRangeBar
        from={from ?? ''}
        to={to ?? ''}
        onChange={setRange}
        onResetToMonth={() => setRange(currentMonth())}
        error={rangeInvalid ? 'Start date is after the end date.' : undefined}
        actions={
          <button
            type="button"
            onClick={download}
            disabled={!canExport || downloading || rangeInvalid}
            title={canExport ? 'Download this report as Excel' : NO_EXPORT_RIGHT}
            className="interactive inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-[var(--color-primary)] px-3 text-sm font-semibold text-charcoal hover:bg-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {downloading ? (
              <Spinner size="sm" />
            ) : (
              <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
              </svg>
            )}
            {downloading ? 'Preparing' : 'Download Excel'}
          </button>
        }
      />

      {downloadError && (
        <p role="alert" className="rounded-lg border border-[var(--color-danger)] bg-white px-4 py-3 text-sm text-[var(--color-danger)]">
          {downloadError}
        </p>
      )}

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
    </div>
  );
}

/** Quiet return path, sitting above the page title where a breadcrumb would. */
function BackToReports() {
  return (
    <Link
      href="/reports"
      className="interactive inline-flex items-center gap-1.5 rounded-md text-xs font-semibold uppercase tracking-[0.08em] text-neutral-500 hover:text-[var(--color-primary-accessible)]"
    >
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
      </svg>
      All reports
    </Link>
  );
}
