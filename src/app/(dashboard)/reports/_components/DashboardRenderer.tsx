'use client';

import { useMemo } from 'react';
// Imported per-file rather than through the charts barrel on purpose: the
// barrel re-exports GroupedBar, which pulls recharts into whatever imports it,
// and this dashboard draws entirely with the hand-rolled SVG charts.
import AreaTrend from '@/components/charts/AreaTrend';
import BarList from '@/components/charts/BarList';
import ChartEmpty from '@/components/charts/ChartEmpty';
import ColumnChart from '@/components/charts/ColumnChart';
import Donut from '@/components/charts/Donut';
import LineChart from '@/components/charts/LineChart';
import StatTile from '@/components/charts/StatTile';
import { formatChartDate } from '@/components/charts/chart-tokens';
import { cellText, formatAxisValue, formatValue } from '../_lib/vizFormat';
import { useChartWidth } from '../_lib/useChartWidth';
import {
  buildChartModel,
  buildEntityColors,
  chartFormat,
  chartSpan,
  collectEntities,
  type ChartModel,
} from '../_lib/vizSeries';
import type { ReportSheet, ReportViz, VizChart, VizFormat } from '../_lib/vizTypes';
import ChartCard from './ChartCard';
import { SPAN_CLASS, modelCaption, type ChartSpan } from '../_lib/chartLayout';

/** x values are only dates when the shaping says so — otherwise show them raw. */
const identity = (raw: string) => raw;

interface StatGroupProps {
  title: string;
  tiles: { label: string; value: number }[];
  format?: VizFormat;
}

/**
 * A metric/value sheet read out as a titled row of tiles. Stat charts carry no
 * format, and the rows mix counts with rates, so each figure is rendered
 * faithfully (grouped, decimals kept) rather than coerced to an integer — the
 * metric's own label carries the unit.
 */
function StatGroup({ title, tiles, format }: StatGroupProps) {
  return (
    <section className={`min-w-0 ${SPAN_CLASS.full}`} aria-label={title}>
      <h3 className="section-title">{title}</h3>
      <div className="signature-stats mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((tile) => (
          <StatTile
            key={tile.label}
            label={tile.label}
            value={format ? formatValue(tile.value, format) : cellText(tile.value)}
          />
        ))}
      </div>
    </section>
  );
}

/** Axis label formatter for a chart's x values. */
const labelFormatter = (isDateAxis: boolean) => (isDateAxis ? formatChartDate : identity);

// First-paint guess at each slot's width, used until the container is measured.
const VIEW_WIDTH: Record<ChartSpan, number> = { full: 1080, wide: 1080, normal: 520, narrow: 340 };

interface ChartBodyProps {
  model: ChartModel;
  format: VizFormat;
  title: string;
  span: ChartSpan;
}

/**
 * Measures the slot, then hands the real width to the plot. Everything about a
 * chart's layout — bar width, label thinning, tick gutter — follows from it.
 */
function ChartBody({ model, format, title, span }: ChartBodyProps) {
  const [measureRef, viewWidth] = useChartWidth(VIEW_WIDTH[span]);
  return (
    <div ref={measureRef}>
      <Plot model={model} format={format} title={title} viewWidth={viewWidth} />
    </div>
  );
}

interface PlotProps {
  model: ChartModel;
  format: VizFormat;
  title: string;
  viewWidth: number;
}

function Plot({ model, format, title, viewWidth }: PlotProps) {
  const readValue = (value: number) => formatValue(value, format);
  const readTick = (value: number) => formatAxisValue(value, format);

  switch (model.kind) {
    case 'empty':
      return <ChartEmpty height={160} description={model.reason} />;

    case 'column':
      return (
        <ColumnChart
          data={model.data}
          series={model.series}
          stacked={model.stacked}
          valueFormat={readValue}
          axisFormat={readTick}
          measureLabel={model.measureLabel}
          formatLabel={labelFormatter(model.isDateAxis)}
          viewWidth={viewWidth}
        />
      );

    case 'line':
      return (
        <LineChart
          fill
          viewWidth={viewWidth}
          points={model.points}
          label={title}
          seriesLabel={model.measureLabel}
          color={model.color}
          valueFormat={readValue}
          axisFormat={readTick}
          formatLabel={labelFormatter(model.isDateAxis)}
        />
      );

    case 'area':
      return (
        <AreaTrend
          fill
          viewWidth={viewWidth}
          series={model.series}
          keys={model.keys}
          period="day"
          valueFormat={readValue}
          axisFormat={readTick}
          formatLabel={labelFormatter(model.isDateAxis)}
        />
      );

    case 'donut':
      // Full-row card, but the legend stays beside the ring rather than
      // stretching its values to the far edge.
      return (
        <div className="max-w-2xl">
          <Donut
            items={model.items}
            colorFn={model.colorFor}
            centerLabel={model.centerLabel}
            label={title}
            valueFormat={readTick}
          />
        </div>
      );

    case 'hbar':
      return <BarList items={model.items} colorFn={model.colorFor} valueFormat={readValue} />;

    case 'stat':
      // Rendered by the caller as a bare StatTile — a tile inside a card would
      // draw two surfaces for one figure.
      return null;
  }
}

interface DashboardRendererProps {
  viz: ReportViz;
  sheets: ReportSheet[];
}

/**
 * Maps the server's declarative chart specs onto the chart kit. Colors are
 * resolved once for the whole dashboard so one entity keeps one hue across
 * every chart on the page, and each card's width comes from how much its chart
 * carries rather than from a fixed grid.
 */
export default function DashboardRenderer({ viz, sheets }: DashboardRendererProps) {
  const models = useMemo(() => {
    const colors = buildEntityColors(collectEntities(viz, sheets));
    return viz.charts.map((chart: VizChart) => {
      const model = buildChartModel(chart, sheets, colors);
      return { chart, model, span: chartSpan(), format: chartFormat(chart) };
    });
  }, [viz, sheets]);

  if (models.length === 0) return null;

  return (
    <section aria-label="Charts" className="stagger-in grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-6">
      {models.map(({ chart, model, span, format }) =>
        // Chart titles are unique within one report's viz config (the server
        // builders test resolves them), so the title is a stable identity.
        model.kind === 'stat' ? (
          <StatGroup key={chart.title} title={chart.title} tiles={model.tiles} format={chart.format} />
        ) : (
          <ChartCard key={chart.title} title={chart.title} caption={modelCaption(model)} span={span}>
            <ChartBody model={model} format={format} title={chart.title} span={span} />
          </ChartCard>
        ),
      )}
    </section>
  );
}
