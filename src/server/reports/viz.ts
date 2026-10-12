// Dashboard descriptions for the report sheets.
//
// A viz never carries data — it names sheets and column keys the builder
// already produces, so the dashboard and the xlsx download read the same
// numbers by construction. The helpers here cover the two shapes that repeat
// across the registry; everything else is written out at the definition.
import type { ReportViz, VizChart, VizFormat } from './types';

/**
 * The dashboard counterpart of `metricSheets`: one headline figure off the
 * Summary sheet, read as a trend from By Month. Mirrors that helper's sheet
 * and column names exactly — change one and you must change the other.
 */
export function metricViz(options: {
  /** KPI caption. Usually the metric name without its unit suffix. */
  label: string;
  /** Title for the by-month chart. */
  trendTitle: string;
  format: VizFormat;
  /** 'line' for a rate or a running total, 'bar' for a discrete monthly count. */
  trend?: 'line' | 'bar';
  tableSheet: string;
  /** Appended after the trend chart — a breakdown the report carries itself. */
  extraCharts?: VizChart[];
  extraKpis?: ReportViz['kpis'];
}): ReportViz {
  const { label, trendTitle, format, trend = 'line', tableSheet, extraCharts = [], extraKpis = [] } = options;
  return {
    kpis: [{ label, sheet: 'Summary', agg: 'first', column: 'value', format }, ...extraKpis],
    charts: [
      { type: trend, title: trendTitle, sheet: 'By Month', x: 'month', y: 'value', format },
      ...extraCharts,
    ],
    tableSheet,
  };
}

/** A metric/value sheet rendered as a row of stat tiles rather than a chart. */
export function statChart(sheet: string, title: string): VizChart {
  return { type: 'stat', title, sheet, x: 'metric', y: 'value' };
}

/** Top-N cut shared by every ranked hbar. Beyond this the bars are unreadable. */
export const TOP_N = 15;

/**
 * Title for a chart cut at TOP_N, so the cut is visible next to a KPI that
 * counts every row (e.g. "Drivers 19" beside a 15-bar chart).
 */
export function topNTitle(title: string): string {
  return `${title} (top ${TOP_N})`;
}
