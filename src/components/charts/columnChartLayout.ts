import type { ColumnDatum, ColumnSeries } from './ColumnChart';

// Static grid fractions — hoisted so they aren't reallocated every render.
export const GRID_LINES = [0, 0.25, 0.5, 0.75, 1];

// Geometry. Own layout rather than CHART_LAYOUT: columns need a deeper bottom
// pad for category labels and a wider left pad for formatted tick values.
export const DEFAULT_W = 560;
const MIN_PAD_L = 40;
export const PAD_R = 12;
export const PAD_T = 18;
const PAD_B = 34;

// Mark specs (dataviz §marks): 2px of surface between adjacent marks, a 4px
// rounded data-end, and a bar no wider than it needs to be.
const GAP = 2;
const END_RADIUS = 4;
const MAX_BAR_W = 22;

// Approximate advance width of the chart's 12px label font, in viewBox units.
export const CHAR_W = 6.6;

export interface ColumnMark {
  id: string;
  di: number;
  x: number;
  w: number;
  y: number;
  h: number;
  color: string;
  rounded: boolean;
}

export interface ColumnLayout {
  W: number;
  H: number;
  padL: number;
  innerH: number;
  slotW: number;
  tickLabels: string[];
  y: (value: number) => number;
  marks: ColumnMark[];
  totals: number[];
  peakIdx: number;
  shownLabels: string[];
  labelEvery: number;
  truncate: (text: string) => string;
  ariaLabel: string;
}

export interface ColumnLayoutInput {
  data: ColumnDatum[];
  series: ColumnSeries[];
  stacked: boolean;
  height: number;
  viewWidth: number;
  tick: (value: number) => string;
  valueFormat: (value: number) => string;
  measureLabel?: string;
  formatLabel?: (raw: string) => string;
}

/**
 * A rounded-top rectangle anchored to the baseline — square at the bottom so
 * stacked segments sit flush, rounded only at the data end.
 */
export function barPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return '';
  const r = Math.min(END_RADIUS, h, w / 2);
  return `M${x},${y + h} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h} Z`;
}

/** A "nice" axis ceiling — a round number at or above the peak. */
function niceCeiling(max: number): number {
  if (max <= 0) return 5;
  const magnitude = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) {
    const candidate = step * magnitude;
    if (candidate >= max) return candidate;
  }
  return 10 * magnitude;
}

function positive(datum: ColumnDatum, key: string): number {
  return Math.max(0, datum.values[key] ?? 0);
}

function buildMarks(
  data: ColumnDatum[],
  series: ColumnSeries[],
  stacked: boolean,
  padL: number,
  slotW: number,
  barW: number,
  baseline: number,
  y: (value: number) => number,
): ColumnMark[] {
  return data.flatMap((datum, di) => {
    const slotX = padL + di * slotW;
    if (stacked) {
      const x = slotX + (slotW - barW) / 2;
      // Cumulative offsets computed up front rather than by mutating a closure
      // variable inside the map callback (rules-of-react purity — see Donut).
      const below = series.map((s, si) =>
        series.slice(0, si).reduce((sum, prior) => sum + positive(datum, prior.key), 0),
      );
      return series.flatMap((s, si) => {
        const value = positive(datum, s.key);
        if (value === 0) return [];
        const yTop = y(below[si] + value);
        const yBottom = y(below[si]);
        // Each segment but the top one gives up GAP off its top edge, so the
        // surface shows through between fills.
        const isTop = si === series.length - 1;
        const h = Math.max(0, yBottom - yTop - (isTop ? 0 : GAP));
        return [{ id: `${di}-${s.key}`, di, x, w: barW, y: yTop + (isTop ? 0 : GAP), h, color: s.color, rounded: isTop }];
      });
    }
    const groupW = barW * series.length + GAP * (series.length - 1);
    const startX = slotX + (slotW - groupW) / 2;
    return series.flatMap((s, si) => {
      const value = positive(datum, s.key);
      if (value === 0) return [];
      const yTop = y(value);
      return [{
        id: `${di}-${s.key}`,
        di,
        x: startX + si * (barW + GAP),
        w: barW,
        y: yTop,
        h: baseline - yTop,
        color: s.color,
        rounded: true,
      }];
    });
  });
}

/** Everything the SVG needs, derived once per render from the props. */
export function computeColumnLayout({
  data,
  series,
  stacked,
  height,
  viewWidth,
  tick,
  valueFormat,
  measureLabel,
  formatLabel,
}: ColumnLayoutInput): ColumnLayout {
  const W = viewWidth;
  const H = height;
  const totals = data.map((d) => series.reduce((sum, s) => sum + positive(d, s.key), 0));
  const peakValue = stacked
    ? Math.max(...totals)
    : Math.max(...data.flatMap((d) => series.map((s) => positive(d, s.key))));
  const niceMax = niceCeiling(peakValue);

  // Left pad grows with the widest tick label, so a formatted money value like
  // "S$172.3k" can't be clipped by a fixed gutter.
  const tickLabels = GRID_LINES.map((g) => tick(niceMax * (1 - g)));
  const padL = Math.max(MIN_PAD_L, Math.max(...tickLabels.map((l) => l.length)) * CHAR_W + 10);

  const innerW = W - padL - PAD_R;
  const innerH = H - PAD_T - PAD_B;
  const slotW = innerW / data.length;
  const y = (value: number) => PAD_T + innerH - (value / niceMax) * innerH;

  // One bar per column when stacked, one per series when grouped.
  const barW = stacked
    ? Math.min(MAX_BAR_W, slotW - GAP * 2)
    : Math.min(MAX_BAR_W, (slotW - GAP * (series.length + 1)) / series.length);

  const marks = buildMarks(data, series, stacked, padL, slotW, barW, PAD_T + innerH, y);

  // Category labels: thin them out until the widest one fits its own share of
  // the axis, then truncate whatever is still too long. Driven by the formatted
  // label so a date axis gets "1 Jul" spacing, not "2026-07-01" spacing.
  const shownLabels = data.map((d) => (formatLabel ? formatLabel(d.label) : d.label));
  const widestLabel = Math.max(...shownLabels.map((l) => l.length), 1);
  const labelEvery = Math.max(1, Math.ceil((widestLabel * CHAR_W + 8) / slotW));
  const maxChars = Math.max(4, Math.floor((slotW * labelEvery - 8) / CHAR_W));
  const truncate = (text: string) => (text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text);

  // Selective direct label — the peak column only, never a number per mark.
  const peakIdx = totals.reduce((best, value, i) => (value > totals[best] ? i : best), 0);
  const grandTotal = totals.reduce((sum, value) => sum + value, 0);

  const ariaLabel = [
    series.length === 1 ? `${measureLabel ?? series[0].label} by category` : `${stacked ? 'Stacked' : 'Grouped'} columns: ${series.map((s) => s.label).join(', ')}`,
    `total ${valueFormat(grandTotal)}`,
    `peak ${valueFormat(totals[peakIdx])} at ${shownLabels[peakIdx]}`,
  ].join(', ');

  return { W, H, padL, innerH, slotW, tickLabels, y, marks, totals, peakIdx, shownLabels, labelEvery, truncate, ariaLabel };
}
