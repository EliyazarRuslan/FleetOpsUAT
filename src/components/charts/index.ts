// ── Shared chart library — Module J Wave 0 ────────────────────────────────
// Barrel export for the FleetOps chart components. Verbatim-extracted SVG
// charts (LineChart, Donut, HeatGrid, BarList) plus new charts (AreaTrend,
// GroupedBar, Leaderboard, StatTile). All consume the shared CSS-var tokens.

export { default as LineChart } from './LineChart';
export type { LineChartProps } from './LineChart';

export { default as Donut } from './Donut';
export type { DonutProps } from './Donut';

export { default as HeatGrid } from './HeatGrid';
export type { HeatGridProps } from './HeatGrid';

export { default as BarList } from './BarList';
export type { BarListProps } from './BarList';

export { default as AreaTrend } from './AreaTrend';
export type { AreaTrendProps, AreaTrendSeries, AreaTrendKey } from './AreaTrend';

export { default as GroupedBar } from './GroupedBar';
export type { GroupedBarProps, GroupedBarSeries } from './GroupedBar';

export { default as ColumnChart } from './ColumnChart';
export type { ColumnChartProps, ColumnDatum, ColumnSeries } from './ColumnChart';

export { default as Leaderboard } from './Leaderboard';
export type { LeaderboardProps, LeaderboardRow } from './Leaderboard';

export { default as StatTile } from './StatTile';
export type { StatTileProps } from './StatTile';

// Re-export shared tokens + helpers.
export {
  CHART, CHART_LAYOUT, CHART_TEXT_MIN, CHART_PRIMARY_RGB, statusColor,
  CAT_PALETTE, CAT_OTHER, CAT_OTHER_LABEL, seriesColor, isStatusSet, formatChartDate,
} from './chart-tokens';

// Chart theme — the shared rules (integer ticks, no smoothing, gaps, legend
// order, tooltip with total, margins, empty state) plus the shared parts.
export { default as ChartTooltip } from './ChartTooltip';
export type { ChartTooltipProps } from './ChartTooltip';
export { default as ChartLegend } from './ChartLegend';
export type { ChartLegendProps } from './ChartLegend';
export { default as ChartEmpty } from './ChartEmpty';
export {
  CHART_LINE_TYPE, CHART_MARGIN, CHART_TICK, CHART_GRID_STROKE, CHART_CURSOR,
  integerAxis, ratioPct, legendOrder, tooltipRows, hasChartData, fillDailyGaps,
} from './theme';
export type { ChartSeries } from './theme';
