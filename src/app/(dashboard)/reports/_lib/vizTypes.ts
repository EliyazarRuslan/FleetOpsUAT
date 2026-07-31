// ── Report dashboard contract ─────────────────────────────────────────────
// Local mirror of the shape src/server/reports/** serves. Duplicated on purpose:
// the client renders against a stable contract and never imports server code.
// Keep in sync with the viz types in src/server/reports/types.ts.

export type VizFormat = 'int' | 'pct' | 'sgd' | 'hours';

export interface VizKpi {
  label: string;
  sheet: string;
  agg: 'count' | 'sum' | 'first';
  column?: string;
  format?: VizFormat;
}

export type VizChartType = 'bar' | 'hbar' | 'line' | 'donut' | 'stat';

export interface VizChart {
  type: VizChartType;
  title: string;
  sheet: string;
  x: string;
  /** One column key for a single series, several for a multi-series chart. */
  y: string | string[];
  format?: VizFormat;
  limit?: number;
  stacked?: boolean;
}

export interface ReportViz {
  kpis?: VizKpi[];
  charts: VizChart[];
  tableSheet?: string;
}

export interface SheetColumn {
  key: string;
  label: string;
}

export interface ReportSheet {
  name: string;
  columns: SheetColumn[];
  rows: Record<string, unknown>[];
  /** Set when the server capped the row count. */
  truncated?: boolean;
}

export interface ReportGroupKey {
  group: 'management' | 'manager';
}

/** GET /api/reports/[key]/data?from&to */
export interface ReportDataPayload {
  key: string;
  label: string;
  description: string;
  group: 'management' | 'manager';
  from: string;
  to: string;
  /** Null for a report that ships no chart spec — the client degrades to the table. */
  viz: ReportViz | null;
  sheets: ReportSheet[];
}

/**
 * What GET /api/reports/[key]/data actually returns on success: the payload's
 * fields at the TOP LEVEL alongside `success: true` — not nested under `data`.
 * Confirmed against the route and its tests.
 */
export interface ReportDataResponse extends ReportDataPayload {
  success: true;
}

/** Failure shape shared by the reports routes (unknown key 404s with this). */
export interface ApiError {
  success: false;
  error: string;
}

/** The nested envelope GET /api/reports uses: `data: { reports, defaultRange }`. */
export interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: string;
}
