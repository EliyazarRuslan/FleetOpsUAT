// ── VizChart → chart model ────────────────────────────────────────────────
// Pure shaping. Turns the server's declarative chart spec plus a sheet of rows
// into exactly what one chart component needs, so DashboardRenderer only has to
// choose a component. Kept free of JSX so it stays unit-testable.

import { CAT_OTHER, CAT_OTHER_LABEL, CAT_PALETTE, isStatusSet, statusColor } from '@/components/charts/chart-tokens';
import { cellText, foldSeries, tallyBy, toNumber, type CategoryDatum } from './vizFormat';
import type { ReportSheet, ReportViz, VizChart, VizFormat, VizKpi } from './vizTypes';

// The single-series color. One measure is one color — never a rainbow of bars —
// and slot 0 keeps charts anchored to the warm end of the brand palette.
export const SINGLE_SERIES_COLOR = CAT_PALETTE[0];

/** How many categories a chart shows before we cut the tail. */
const DEFAULT_LIMIT: Record<string, number> = { hbar: 10, donut: 6, bar: 16, line: 400, stat: 1 };

export interface SeriesDef {
  key: string;
  label: string;
  color: string;
}

export type ChartModel =
  | { kind: 'empty'; reason: string }
  | { kind: 'column'; data: { label: string; values: Record<string, number> }[]; series: SeriesDef[]; stacked: boolean; measureLabel: string; isDateAxis: boolean }
  | { kind: 'hbar'; items: CategoryDatum[]; colorFor: (label: string) => string }
  | { kind: 'line'; points: { date: string; count: number }[]; measureLabel: string; isDateAxis: boolean; color: string }
  | { kind: 'area'; series: { date: string; values: Record<string, number> }[]; keys: SeriesDef[]; isDateAxis: boolean }
  | { kind: 'donut'; items: CategoryDatum[]; colorFor: (label: string) => string; centerLabel: string }
  | { kind: 'stat'; tiles: { label: string; value: number }[] };

/** `y` is one column or several; normalise so shaping has one code path. */
export function seriesKeys(chart: VizChart): string[] {
  return Array.isArray(chart.y) ? chart.y : [chart.y];
}

function columnLabel(sheet: ReportSheet, key: string): string {
  return sheet.columns.find((c) => c.key === key)?.label ?? key;
}

/** ISO-date x values get date tick formatting; anything else stays verbatim. */
function looksLikeDates(labels: readonly string[]): boolean {
  return labels.length > 0 && labels.every((l) => /^\d{4}-\d{2}-\d{2}/.test(l));
}

/**
 * Sum every y column per distinct x value, preserving the row order the server
 * sent — for a time axis or a server-ranked list that order is the meaning.
 */
function groupRows(
  rows: readonly Record<string, unknown>[],
  xKey: string,
  yKeys: readonly string[],
): { label: string; values: Record<string, number> }[] {
  const order: string[] = [];
  const totals = new Map<string, Record<string, number>>();
  for (const row of rows) {
    const label = cellText(row[xKey]) || '—';
    const existing = totals.get(label);
    if (existing === undefined) {
      order.push(label);
      totals.set(label, Object.fromEntries(yKeys.map((k) => [k, toNumber(row[k])])));
    } else {
      // Immutable merge — a fresh record per label rather than in-place edits.
      totals.set(label, Object.fromEntries(yKeys.map((k) => [k, existing[k] + toNumber(row[k])])));
    }
  }
  return order.map((label) => ({ label, values: totals.get(label) as Record<string, number> }));
}

/**
 * A chart's colour *dimension* — the thing its categories are drawn from. Two
 * charts that split by the same dimension share a palette run, so one entity
 * keeps one hue across the dashboard; charts over different dimensions each
 * start at slot 0 instead of competing for the same six slots, which would
 * starve every chart after the first.
 */
export function dimensionKey(chart: VizChart, sheet: ReportSheet): string {
  const keys = seriesKeys(chart);
  if (keys.length > 1) return `measures:${keys.map((k) => columnLabel(sheet, k)).join('|')}`;
  return `category:${chart.x}`;
}

/**
 * Every entity that needs a colour, grouped by dimension and held in the fixed
 * order they first appear. Order within a dimension is load-bearing: it is what
 * stops a filter that drops a series from repainting the survivors.
 */
export function collectEntities(viz: ReportViz, sheets: readonly ReportSheet[]): Map<string, string[]> {
  const byName = new Map(sheets.map((s) => [s.name, s]));
  const byDimension = new Map<string, string[]>();

  const add = (dimension: string, name: string) => {
    if (name === CAT_OTHER_LABEL) return;
    const existing = byDimension.get(dimension);
    if (!existing) {
      byDimension.set(dimension, [name]);
    } else if (!existing.includes(name)) {
      byDimension.set(dimension, [...existing, name]);
    }
  };

  for (const chart of viz.charts) {
    const sheet = byName.get(chart.sheet);
    if (!sheet) continue;
    const keys = seriesKeys(chart);
    const dimension = dimensionKey(chart, sheet);

    if (keys.length > 1) {
      // Multi-measure charts: the entity is the column.
      for (const key of keys) add(dimension, columnLabel(sheet, key));
      continue;
    }
    if (chart.type === 'donut') {
      const items = foldSeries(tallyBy(sheet.rows, chart.x, keys[0]), chart.limit ?? DEFAULT_LIMIT.donut);
      const labels = items.map((i) => i.label);
      // Status sets carry the reserved semantic colors, not palette slots.
      if (!isStatusSet(labels)) labels.forEach((label) => add(dimension, label));
    }
  }
  return byDimension;
}

export interface EntityColors {
  colorFor: (dimension: string, entity: string) => string;
}

/** Assign palette slots per dimension, in the collected order; "Other" is neutral. */
export function buildEntityColors(byDimension: Map<string, string[]>): EntityColors {
  const assigned = new Map<string, string>();
  for (const [dimension, entities] of byDimension) {
    entities.forEach((entity, index) => {
      assigned.set(`${dimension}\u0000${entity}`, CAT_PALETTE[index] ?? CAT_OTHER);
    });
  }
  return {
    colorFor: (dimension: string, entity: string) =>
      entity === CAT_OTHER_LABEL ? CAT_OTHER : assigned.get(`${dimension}\u0000${entity}`) ?? CAT_OTHER,
  };
}

/**
 * Cap a category axis at the chart's limit — but never a date axis. A time axis
 * is a range, not a top-N: silently dropping days off the end would misreport
 * the period the header claims to cover. An explicit `limit` from the server
 * still wins.
 */
function capToLimit<T extends { label: string }>(rows: T[], limit: number, explicit: boolean): T[] {
  if (!explicit && looksLikeDates(rows.map((r) => r.label))) return rows;
  return rows.slice(0, limit);
}

/** Slice a ranked category list down to the chart's limit. */
function rank(items: CategoryDatum[], limit: number): CategoryDatum[] {
  return [...items].sort((a, b) => b.count - a.count).slice(0, limit);
}

/**
 * Build the render model for one chart. Returns an `empty` model — never
 * throws — when the sheet is missing or has no rows, so one thin sheet can't
 * take the whole dashboard down.
 */
export function buildChartModel(chart: VizChart, sheets: readonly ReportSheet[], colors: EntityColors): ChartModel {
  const sheet = sheets.find((s) => s.name === chart.sheet);
  if (!sheet) return { kind: 'empty', reason: `No "${chart.sheet}" sheet in this report.` };
  if (sheet.rows.length === 0) return { kind: 'empty', reason: 'Nothing in this date range.' };

  const keys = seriesKeys(chart);
  const limit = chart.limit ?? DEFAULT_LIMIT[chart.type] ?? 12;
  const measureLabel = columnLabel(sheet, keys[0]);
  const dimension = dimensionKey(chart, sheet);
  const entityColor = (entity: string) => colors.colorFor(dimension, entity);

  switch (chart.type) {
    case 'stat': {
      // A stat chart points at a metric/value sheet and renders as a row of
      // tiles (see the server's statChart helper). Each row is its own metric —
      // a count beside a rate beside a distinct-count — so they are never
      // summed or aggregated, just read out one per tile.
      const tiles = sheet.rows.map((row) => ({
        label: cellText(row[chart.x]) || measureLabel,
        value: toNumber(row[keys[0]]),
      }));
      return { kind: 'stat', tiles };
    }

    case 'donut': {
      // The palette width is the real cap: folding at a larger limit would just
      // hand several distinct slices the same neutral as "Other".
      const items = foldSeries(tallyBy(sheet.rows, chart.x, keys[0]), Math.min(limit, CAT_PALETTE.length));
      const labels = items.map((i) => i.label);
      const useStatus = isStatusSet(labels);
      return {
        kind: 'donut',
        items,
        colorFor: useStatus ? statusColor : entityColor,
        centerLabel: 'TOTAL',
      };
    }

    case 'hbar': {
      const items = rank(tallyBy(sheet.rows, chart.x, keys[0]), limit);
      const useStatus = isStatusSet(items.map((i) => i.label));
      // Single measure → single color. Statuses are the one case where each row
      // legitimately differs, because the color is semantic.
      return { kind: 'hbar', items, colorFor: useStatus ? statusColor : () => SINGLE_SERIES_COLOR };
    }

    case 'line': {
      const grouped = capToLimit(groupRows(sheet.rows, chart.x, keys), limit, chart.limit !== undefined);
      const isDateAxis = looksLikeDates(grouped.map((g) => g.label));
      if (keys.length === 1) {
        return {
          kind: 'line',
          points: grouped.map((g) => ({ date: g.label, count: g.values[keys[0]] })),
          measureLabel,
          isDateAxis,
          color: SINGLE_SERIES_COLOR,
        };
      }
      return {
        kind: 'area',
        series: grouped.map((g) => ({ date: g.label, values: g.values })),
        keys: keys.map((key) => {
          const label = columnLabel(sheet, key);
          return { key, label, color: entityColor(label) };
        }),
        isDateAxis,
      };
    }

    case 'bar':
    default: {
      const data = capToLimit(groupRows(sheet.rows, chart.x, keys), limit, chart.limit !== undefined);
      const series: SeriesDef[] = keys.map((key) => {
        const label = columnLabel(sheet, key);
        return { key, label, color: keys.length === 1 ? SINGLE_SERIES_COLOR : entityColor(label) };
      });
      return {
        kind: 'column',
        data,
        series,
        stacked: chart.stacked === true && keys.length > 1,
        measureLabel,
        isDateAxis: looksLikeDates(data.map((d) => d.label)),
      };
    }
  }
}

/**
 * How much grid a chart earns. Time series and multi-series comparisons carry
 * the most information, so they take the wide slot; a lone stat takes the least.
 * This is what keeps the grid from reading as uniform template cards.
 */
export function chartSpan(chart: VizChart, model: ChartModel): 'full' | 'wide' | 'normal' | 'narrow' {
  // A stat group is a row of tiles across the grid, not a single card.
  if (model.kind === 'stat') return 'full';
  // A stacked band or a long time series needs the horizontal room; a short
  // series or a share-of-total reads fine at half width and pairs up.
  if (model.kind === 'area') return 'full';
  if (model.kind === 'line') return model.points.length > 12 ? 'full' : 'normal';
  if (model.kind === 'column') return model.series.length > 1 || model.data.length > 10 ? 'full' : 'normal';
  return 'normal';
}

/** The KPI/chart format, defaulting to a plain count. */
export function chartFormat(chart: VizChart): VizFormat {
  return chart.format ?? 'int';
}

export interface KpiValue {
  label: string;
  value: number;
  format: VizFormat;
  /** False when the sheet the KPI reads from isn't in the payload. */
  available: boolean;
}

/**
 * Reduce one KPI spec to a figure. A `sum`/`first` KPI without a column can't
 * mean anything, so it degrades to unavailable rather than silently reading 0.
 */
export function computeKpi(kpi: VizKpi, sheets: readonly ReportSheet[]): KpiValue {
  const format = kpi.format ?? 'int';
  const sheet = sheets.find((s) => s.name === kpi.sheet);
  if (!sheet) return { label: kpi.label, value: 0, format, available: false };

  if (kpi.agg === 'count') {
    return { label: kpi.label, value: sheet.rows.length, format, available: true };
  }
  if (!kpi.column) {
    return { label: kpi.label, value: 0, format, available: false };
  }
  if (kpi.agg === 'first') {
    const first = sheet.rows[0];
    return { label: kpi.label, value: first ? toNumber(first[kpi.column]) : 0, format, available: true };
  }
  const total = sheet.rows.reduce((sum, row) => sum + toNumber(row[kpi.column as string]), 0);
  return { label: kpi.label, value: total, format, available: true };
}
