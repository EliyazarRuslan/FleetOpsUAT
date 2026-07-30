// Reports module — shared shapes.
//
// A report is a pure "range in, sheets out" definition. The registry
// (./index) is the only place that knows the full set; the API route and the
// UI both read it, so adding a report is a one-line change there.

export type ReportGroup = 'management' | 'manager';

/** Inclusive ISO (yyyy-mm-dd) date window, in Singapore local dates. */
export interface ReportRange {
  from: string;
  to: string;
}

export interface ReportColumn {
  key: string;
  label: string;
}

export interface ReportSheet {
  /** Excel sheet name — trimmed to 31 chars by the workbook writer. */
  name: string;
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
  /** Free-text line written above the header row. Used where a definition
   *  carries a caveat the column labels can't (e.g. a derived capacity). */
  note?: string;
}

export interface ReportResult {
  sheets: ReportSheet[];
}

/**
 * Dashboard contract.
 *
 * A `viz` is a *description* of how to read a report's own sheets as charts —
 * it carries no data of its own and never changes what `build()` returns. The
 * dashboard route ships the sheets and this description together, so the xlsx
 * download and the on-screen dashboard can never drift apart.
 *
 * Every `sheet`/`x`/`y` here must name a real sheet and column key produced by
 * the report's builder.
 */
export type VizFormat = 'int' | 'pct' | 'sgd' | 'hours';

export interface VizKpi {
  label: string;
  sheet: string;
  agg: 'count' | 'sum' | 'first';
  column?: string;
  format?: VizFormat;
}

export interface VizChart {
  type: 'bar' | 'hbar' | 'line' | 'donut' | 'stat';
  title: string;
  sheet: string;            // sheet name to read rows from
  x: string;                // column key for the category/time axis (or the stat label column)
  y: string | string[];     // value column key(s); array = multi-series
  format?: VizFormat;
  limit?: number;           // top-N (hbar/donut); rest folds into 'Other'
  stacked?: boolean;        // bar only
}

export interface ReportViz {
  kpis?: VizKpi[];
  charts: VizChart[];
  tableSheet?: string;
}

export interface ReportDef {
  /** kebab-case, unique across the registry; also the URL segment. */
  key: string;
  group: ReportGroup;
  label: string;
  /** One line, shown under the label on the Reports page. */
  description: string;
  /** Dashboard description. Absent means download-only — no dashboard offered. */
  viz?: ReportViz;
  build(range: ReportRange): Promise<ReportResult>;
}

/** Registry metadata — what GET /api/reports returns (no builders). */
export interface ReportMeta {
  key: string;
  group: ReportGroup;
  label: string;
  description: string;
  /** True when the report carries a `viz`, i.e. the dashboard view is offered. */
  hasDashboard: boolean;
}
