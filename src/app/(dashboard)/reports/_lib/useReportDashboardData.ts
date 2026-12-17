'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { computeKpi } from './vizSeries';
import type { ApiEnvelope, ReportDataPayload, ReportDataResponse, ReportViz } from './vizTypes';

interface Params {
  reportKey: string;
  from: string;
  to: string;
  enabled: boolean;
}

/** Fetches one report's data for a range and derives the viz inputs the page renders. */
export function useReportDashboardData({ reportKey, from, to, enabled }: Params) {
  const { data, isLoading, isError, error, refetch } = useQuery<ReportDataResponse | ApiEnvelope<ReportDataPayload>>({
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
    enabled,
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

  const hasAnyRows = useMemo(
    () => payload?.sheets.some((sheet) => sheet.rows.length > 0) ?? false,
    [payload],
  );

  return { payload, viz, kpis, tableSheet, hasAnyRows, isLoading, isError, error, refetch };
}
