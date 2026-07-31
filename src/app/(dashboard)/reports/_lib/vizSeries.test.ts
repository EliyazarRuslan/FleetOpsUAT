import { describe, it, expect } from 'vitest';
import { CAT_PALETTE } from '@/components/charts/chart-tokens';
import {
  SINGLE_SERIES_COLOR,
  buildChartModel,
  buildEntityColors,
  chartSpan,
  collectEntities,
  computeKpi,
  seriesKeys,
} from './vizSeries';
import type { ReportSheet, ReportViz, VizChart } from './vizTypes';
import { SPAN_CLASS } from './chartLayout';

const sheet = (name: string, columns: [string, string][], rows: Record<string, unknown>[]): ReportSheet => ({
  name,
  columns: columns.map(([key, label]) => ({ key, label })),
  rows,
});

describe('seriesKeys', () => {
  it('normalises one column or several to an array', () => {
    expect(seriesKeys({ type: 'bar', title: 't', sheet: 's', x: 'x', y: 'a' })).toEqual(['a']);
    expect(seriesKeys({ type: 'bar', title: 't', sheet: 's', x: 'x', y: ['a', 'b'] })).toEqual(['a', 'b']);
  });
});

describe('buildEntityColors', () => {
  const dim = (entities: string[], key = 'category:team') => new Map([[key, entities]]);

  it('assigns palette slots in the order given', () => {
    const colors = buildEntityColors(dim(['Recovery', 'Workshop', 'Detailing']));
    expect(colors.colorFor('category:team', 'Recovery')).toBe(CAT_PALETTE[0]);
    expect(colors.colorFor('category:team', 'Workshop')).toBe(CAT_PALETTE[1]);
    expect(colors.colorFor('category:team', 'Detailing')).toBe(CAT_PALETTE[2]);
  });

  it('restarts the palette per dimension so later charts are not starved', () => {
    const colors = buildEntityColors(
      new Map([
        ['category:team', ['Recovery', 'Workshop', 'Detailing']],
        ['category:workshop', ['Pandan Loop', 'Kranji']],
      ]),
    );
    // A different dimension begins at slot 0 again rather than continuing at 3.
    expect(colors.colorFor('category:workshop', 'Pandan Loop')).toBe(CAT_PALETTE[0]);
    expect(colors.colorFor('category:workshop', 'Kranji')).toBe(CAT_PALETTE[1]);
    expect(colors.colorFor('category:team', 'Recovery')).toBe(CAT_PALETTE[0]);
  });

  it('paints Other neutral without consuming a palette slot', () => {
    const colors = buildEntityColors(dim(['A', 'B']));
    expect(colors.colorFor('category:team', 'Other')).not.toBe(CAT_PALETTE[2]);
    expect(colors.colorFor('category:team', 'B')).toBe(CAT_PALETTE[1]);
  });

  it('falls back to neutral past the palette rather than inventing a hue', () => {
    const colors = buildEntityColors(dim(['a', 'b', 'c', 'd', 'e', 'f', 'g']));
    expect(CAT_PALETTE).not.toContain(colors.colorFor('category:team', 'g'));
  });

  it('gives an unknown entity a neutral rather than throwing', () => {
    expect(buildEntityColors(new Map()).colorFor('nope', 'mystery')).toBeTruthy();
  });
});

describe('collectEntities', () => {
  const sheets = [
    sheet('Jobs', [['recovery', 'Recovery'], ['workshop', 'Workshop'], ['day', 'Day']], [
      { day: '2026-07-01', recovery: 3, workshop: 2 },
    ]),
    sheet('Split', [['team', 'Team'], ['jobs', 'Jobs']], [
      { team: 'Recovery', jobs: 4 },
      { team: 'Detailing', jobs: 1 },
    ]),
  ];

  it('collects multi-measure columns and donut slices in first-appearance order', () => {
    const viz: ReportViz = {
      charts: [
        { type: 'line', title: 'Trend', sheet: 'Jobs', x: 'day', y: ['recovery', 'workshop'] },
        { type: 'donut', title: 'Split', sheet: 'Split', x: 'team', y: 'jobs' },
      ],
    };
    const collected = collectEntities(viz, sheets);
    expect(collected.get('measures:Recovery|Workshop')).toEqual(['Recovery', 'Workshop']);
    expect(collected.get('category:team')).toEqual(['Recovery', 'Detailing']);
  });

  it('keeps one entity to one color across charts over the same dimension', () => {
    const viz: ReportViz = {
      charts: [
        { type: 'line', title: 'Trend', sheet: 'Jobs', x: 'day', y: ['recovery', 'workshop'] },
        { type: 'bar', title: 'Same measures', sheet: 'Jobs', x: 'day', y: ['recovery', 'workshop'] },
      ],
    };
    const colors = buildEntityColors(collectEntities(viz, sheets));
    const area = buildChartModel(viz.charts[0], sheets, colors);
    const column = buildChartModel(viz.charts[1], sheets, colors);
    if (area.kind !== 'area' || column.kind !== 'column') throw new Error('unexpected models');

    const inArea = area.keys.find((k) => k.label === 'Recovery')?.color;
    const inColumn = column.series.find((s) => s.label === 'Recovery')?.color;
    expect(inArea).toBe(CAT_PALETTE[0]);
    expect(inColumn).toBe(inArea);
  });

  it('gives every donut its own palette run instead of sharing six slots', () => {
    const workshops = sheet('Shops', [['shop', 'Shop'], ['n', 'Jobs']], [
      { shop: 'Pandan Loop', n: 9 },
      { shop: 'Kranji', n: 4 },
    ]);
    const viz: ReportViz = {
      charts: [
        { type: 'donut', title: 'Teams', sheet: 'Split', x: 'team', y: 'jobs' },
        { type: 'donut', title: 'Shops', sheet: 'Shops', x: 'shop', y: 'n' },
      ],
    };
    const colors = buildEntityColors(collectEntities(viz, [...sheets, workshops]));
    const shops = buildChartModel(viz.charts[1], [...sheets, workshops], colors);
    if (shops.kind !== 'donut') throw new Error('expected donut');
    // Would have been neutral if the first donut had eaten the palette.
    expect(shops.colorFor('Pandan Loop')).toBe(CAT_PALETTE[0]);
    expect(shops.colorFor('Kranji')).toBe(CAT_PALETTE[1]);
  });

  it('skips charts whose sheet is missing', () => {
    const viz: ReportViz = {
      charts: [{ type: 'donut', title: 'Gone', sheet: 'Nope', x: 'team', y: 'jobs' }],
    };
    expect(collectEntities(viz, sheets).size).toBe(0);
  });

  it('leaves status slices to the semantic palette', () => {
    const statusSheet = sheet('Status', [['status', 'Status'], ['n', 'Count']], [
      { status: 'COMPLETED', n: 5 },
      { status: 'FAILED', n: 2 },
    ]);
    const viz: ReportViz = {
      charts: [{ type: 'donut', title: 'By status', sheet: 'Status', x: 'status', y: 'n' }],
    };
    expect(collectEntities(viz, [statusSheet]).size).toBe(0);
  });
});

describe('buildChartModel', () => {
  const colors = buildEntityColors(new Map([['measures:Recovery|Workshop', ['Recovery', 'Workshop']]]));
  const jobs = sheet('Jobs', [['day', 'Day'], ['recovery', 'Recovery'], ['workshop', 'Workshop']], [
    { day: '2026-07-01', recovery: 3, workshop: 2 },
    { day: '2026-07-02', recovery: 1, workshop: 4 },
  ]);

  it('reports an empty model when the sheet is missing', () => {
    const model = buildChartModel({ type: 'bar', title: 't', sheet: 'Nope', x: 'day', y: 'recovery' }, [jobs], colors);
    expect(model.kind).toBe('empty');
  });

  it('reports an empty model for a sheet with no rows', () => {
    const bare = sheet('Jobs', [['day', 'Day']], []);
    const model = buildChartModel({ type: 'bar', title: 't', sheet: 'Jobs', x: 'day', y: 'recovery' }, [bare], colors);
    expect(model).toEqual({ kind: 'empty', reason: 'Nothing in this date range.' });
  });

  it('gives a single-measure column chart one color, not a rainbow', () => {
    const model = buildChartModel({ type: 'bar', title: 't', sheet: 'Jobs', x: 'day', y: 'recovery' }, [jobs], colors);
    if (model.kind !== 'column') throw new Error('expected column');
    expect(model.series).toHaveLength(1);
    expect(model.series[0].color).toBe(SINGLE_SERIES_COLOR);
    expect(model.stacked).toBe(false);
  });

  it('only stacks when there is more than one measure', () => {
    const one = buildChartModel({ type: 'bar', title: 't', sheet: 'Jobs', x: 'day', y: 'recovery', stacked: true }, [jobs], colors);
    const two = buildChartModel({ type: 'bar', title: 't', sheet: 'Jobs', x: 'day', y: ['recovery', 'workshop'], stacked: true }, [jobs], colors);
    if (one.kind !== 'column' || two.kind !== 'column') throw new Error('expected columns');
    expect(one.stacked).toBe(false);
    expect(two.stacked).toBe(true);
  });

  it('sums duplicate x values instead of drawing two bars for one category', () => {
    const dupes = sheet('Jobs', [['day', 'Day'], ['n', 'Jobs']], [
      { day: '2026-07-01', n: 2 },
      { day: '2026-07-01', n: 3 },
      { day: '2026-07-02', n: 1 },
    ]);
    const model = buildChartModel({ type: 'bar', title: 't', sheet: 'Jobs', x: 'day', y: 'n' }, [dupes], colors);
    if (model.kind !== 'column') throw new Error('expected column');
    expect(model.data).toEqual([
      { label: '2026-07-01', values: { n: 5 } },
      { label: '2026-07-02', values: { n: 1 } },
    ]);
  });

  it('never truncates a date axis — the range must match the header', () => {
    const month = sheet(
      'Daily',
      [['day', 'Day'], ['n', 'Jobs']],
      Array.from({ length: 21 }, (_, i) => ({ day: `2026-07-${String(i + 1).padStart(2, '0')}`, n: i })),
    );
    const model = buildChartModel({ type: 'bar', title: 't', sheet: 'Daily', x: 'day', y: 'n' }, [month], colors);
    if (model.kind !== 'column') throw new Error('expected column');
    expect(model.data).toHaveLength(21);
    expect(model.data[20].label).toBe('2026-07-21');
  });

  it('still honours an explicit limit on a date axis', () => {
    const month = sheet(
      'Daily',
      [['day', 'Day'], ['n', 'Jobs']],
      Array.from({ length: 21 }, (_, i) => ({ day: `2026-07-${String(i + 1).padStart(2, '0')}`, n: i })),
    );
    const model = buildChartModel({ type: 'bar', title: 't', sheet: 'Daily', x: 'day', y: 'n', limit: 7 }, [month], colors);
    if (model.kind !== 'column') throw new Error('expected column');
    expect(model.data).toHaveLength(7);
  });

  it('caps a plain category axis at the limit', () => {
    const many = sheet(
      'Sites',
      [['site', 'Site'], ['n', 'Jobs']],
      Array.from({ length: 30 }, (_, i) => ({ site: `Site ${i}`, n: i })),
    );
    const model = buildChartModel({ type: 'bar', title: 't', sheet: 'Sites', x: 'site', y: 'n' }, [many], colors);
    if (model.kind !== 'column') throw new Error('expected column');
    expect(model.data).toHaveLength(16);
  });

  it('routes one measure to a line and several to a stacked area', () => {
    const single = buildChartModel({ type: 'line', title: 't', sheet: 'Jobs', x: 'day', y: 'recovery' }, [jobs], colors);
    const multi = buildChartModel({ type: 'line', title: 't', sheet: 'Jobs', x: 'day', y: ['recovery', 'workshop'] }, [jobs], colors);
    expect(single.kind).toBe('line');
    expect(multi.kind).toBe('area');
  });

  it('flags an ISO date axis and a non-date axis', () => {
    const dated = buildChartModel({ type: 'line', title: 't', sheet: 'Jobs', x: 'day', y: 'recovery' }, [jobs], colors);
    const named = sheet('Jobs', [['bucket', 'Bucket'], ['n', 'Jobs']], [{ bucket: 'Week 1', n: 4 }]);
    const words = buildChartModel({ type: 'line', title: 't', sheet: 'Jobs', x: 'bucket', y: 'n' }, [named], colors);
    if (dated.kind !== 'line' || words.kind !== 'line') throw new Error('expected lines');
    expect(dated.isDateAxis).toBe(true);
    expect(words.isDateAxis).toBe(false);
  });

  it('ranks an hbar high to low and caps it at the limit', () => {
    const drivers = sheet('Drivers', [['name', 'Driver'], ['n', 'Jobs']], [
      { name: 'Aisyah', n: 2 },
      { name: 'Bala', n: 9 },
      { name: 'Chandra', n: 5 },
    ]);
    const model = buildChartModel({ type: 'hbar', title: 't', sheet: 'Drivers', x: 'name', y: 'n', limit: 2 }, [drivers], colors);
    if (model.kind !== 'hbar') throw new Error('expected hbar');
    expect(model.items).toEqual([{ label: 'Bala', count: 9 }, { label: 'Chandra', count: 5 }]);
    expect(model.colorFor('Bala')).toBe(SINGLE_SERIES_COLOR);
  });

  it('folds a donut past six slices into Other', () => {
    const many = sheet(
      'Sites',
      [['site', 'Site'], ['n', 'Jobs']],
      [9, 8, 7, 6, 5, 4, 3, 2].map((n, i) => ({ site: `Site ${i}`, n })),
    );
    const model = buildChartModel({ type: 'donut', title: 't', sheet: 'Sites', x: 'site', y: 'n' }, [many], colors);
    if (model.kind !== 'donut') throw new Error('expected donut');
    expect(model.items).toHaveLength(7);
    expect(model.items[6]).toEqual({ label: 'Other', count: 5 });
  });

  it('reads a metric/value sheet out as one tile per metric, never summed', () => {
    // The rows are unrelated metrics — a count, a rate, a distinct-count — so a
    // total would be meaningless. This is the server's statChart shape.
    const metrics = sheet('Summary', [['metric', 'Metric'], ['value', 'Value']], [
      { metric: 'Jobs in range', value: 42 },
      { metric: 'Jobs with a replacement', value: 12 },
      { metric: 'Share of jobs (%)', value: 28.6 },
    ]);
    const model = buildChartModel({ type: 'stat', title: 'Replacements', sheet: 'Summary', x: 'metric', y: 'value' }, [metrics], colors);
    if (model.kind !== 'stat') throw new Error('expected stat');
    expect(model.tiles).toEqual([
      { label: 'Jobs in range', value: 42 },
      { label: 'Jobs with a replacement', value: 12 },
      { label: 'Share of jobs (%)', value: 28.6 },
    ]);
  });

  it('falls back to the measure label when a metric row has no name', () => {
    const metrics = sheet('Summary', [['metric', 'Metric'], ['value', 'Total']], [{ metric: null, value: 7 }]);
    const model = buildChartModel({ type: 'stat', title: 'x', sheet: 'Summary', x: 'metric', y: 'value' }, [metrics], colors);
    if (model.kind !== 'stat') throw new Error('expected stat');
    expect(model.tiles).toEqual([{ label: 'Total', value: 7 }]);
  });

  it('caps donut folding at the palette width even when the server asks for more', () => {
    const many = sheet(
      'Sites',
      [['site', 'Site'], ['n', 'Jobs']],
      Array.from({ length: 12 }, (_, i) => ({ site: `Site ${i}`, n: 12 - i })),
    );
    const model = buildChartModel({ type: 'donut', title: 't', sheet: 'Sites', x: 'site', y: 'n', limit: 10 }, [many], colors);
    if (model.kind !== 'donut') throw new Error('expected donut');
    // 6 coloured slices + one neutral Other, not 10 slices where 4 share a grey.
    expect(model.items).toHaveLength(7);
    expect(model.items[6].label).toBe('Other');
  });
});

describe('chartSpan', () => {
  const chart: VizChart = { type: 'bar', title: 't', sheet: 's', x: 'x', y: 'y' };

  const point = (i: number) => ({ date: `2026-07-${String(i + 1).padStart(2, '0')}`, count: i });

  it('varies the grid slot by how much the chart carries', () => {
    expect(chartSpan(chart, { kind: 'stat', tiles: [{ label: 'a', value: 1 }] })).toBe('full');
    expect(chartSpan(chart, { kind: 'area', series: [], keys: [], isDateAxis: true })).toBe('full');
    expect(chartSpan(chart, { kind: 'donut', items: [], colorFor: () => '#000', centerLabel: 'TOTAL' })).toBe('normal');
    expect(chartSpan(chart, { kind: 'hbar', items: [], colorFor: () => '#000' })).toBe('normal');
  });

  it('gives a long time series the full row and a short one a half', () => {
    const long = { kind: 'line' as const, points: Array.from({ length: 30 }, (_, i) => point(i)), measureLabel: 'x', isDateAxis: true, color: '#000' };
    const short = { ...long, points: long.points.slice(0, 4) };
    expect(chartSpan(chart, long)).toBe('full');
    expect(chartSpan(chart, short)).toBe('normal');
  });

  it('widens a column chart once it holds several series or many categories', () => {
    const single = { kind: 'column' as const, data: [], series: [{ key: 'a', label: 'A', color: '#000' }], stacked: false, measureLabel: 'A', isDateAxis: false };
    const multi = { ...single, series: [...single.series, { key: 'b', label: 'B', color: '#111' }] };
    const many = { ...single, data: Array.from({ length: 21 }, (_, i) => ({ label: `d${i}`, values: { a: i } })) };
    expect(chartSpan(chart, single)).toBe('normal');
    expect(chartSpan(chart, multi)).toBe('full');
    expect(chartSpan(chart, many)).toBe('full');
  });

  it('only uses spans that tile the six-column grid', () => {
    // A 4-and-3 pairing sums to 7 and forces a wrap, leaving dead columns.
    for (const cls of Object.values(SPAN_CLASS)) {
      const lg = /lg:col-span-(\d)/.exec(cls);
      expect(lg).not.toBeNull();
      expect(6 % Number(lg?.[1])).toBe(0);
    }
  });
});

describe('computeKpi', () => {
  const bills = sheet('Bills', [['amount', 'Amount']], [{ amount: '120.50' }, { amount: 79.5 }]);

  it('counts rows', () => {
    expect(computeKpi({ label: 'Bills', sheet: 'Bills', agg: 'count' }, [bills])).toEqual({
      label: 'Bills', value: 2, format: 'int', available: true,
    });
  });

  it('sums a column, coercing DECIMAL text', () => {
    expect(computeKpi({ label: 'Billed', sheet: 'Bills', agg: 'sum', column: 'amount', format: 'sgd' }, [bills])).toEqual({
      label: 'Billed', value: 200, format: 'sgd', available: true,
    });
  });

  it('reads the first row', () => {
    const kpi = computeKpi({ label: 'Top', sheet: 'Bills', agg: 'first', column: 'amount' }, [bills]);
    expect(kpi.value).toBe(120.5);
  });

  it('marks a missing sheet unavailable instead of reporting a zero', () => {
    expect(computeKpi({ label: 'Gone', sheet: 'Nope', agg: 'count' }, [bills]).available).toBe(false);
  });

  it('marks a sum with no column unavailable', () => {
    expect(computeKpi({ label: 'Bad', sheet: 'Bills', agg: 'sum' }, [bills]).available).toBe(false);
  });
});
