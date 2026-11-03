import { CHART_LAYOUT } from './chart-tokens';
import { integerAxis } from './theme';

// Approximate advance width of the 12px axis-label font, in viewBox units.
const CHAR_W = 6.6;

interface AreaDatum {
  date: string;
  values: Record<string, number>;
}

interface AreaKey {
  key: string;
  color: string;
}

export interface AreaLayout {
  W: number;
  H: number;
  padL: number;
  padR: number;
  padT: number;
  innerH: number;
  slotW: number;
  ticks: { value: number; y: number; label: string }[];
  x: (i: number) => number;
  bands: { key: string; color: string; d: string }[];
  xTicks: number[];
  totals: number[];
}

const valueOf = (datum: AreaDatum, key: string) => Math.max(0, datum.values[key] ?? 0);

/** Geometry for the stacked area chart: whole-number ticks, gutter sized to the widest tick, one band per key. */
export function computeAreaLayout(
  series: readonly AreaDatum[],
  keys: readonly AreaKey[],
  viewWidth: number | undefined,
  readTick: (value: number) => string,
): AreaLayout {
  const { H, PAD_R, PAD_T, PAD_B } = CHART_LAYOUT;
  const W = viewWidth ?? CHART_LAYOUT.W;
  const totals = series.map((s) => keys.reduce((sum, k) => sum + valueOf(s, k.key), 0));
  const axis = integerAxis(Math.max(0, ...totals));
  const labels = axis.ticks.map(readTick);
  const padL = Math.max(CHART_LAYOUT.PAD_L, Math.max(...labels.map((l) => l.length)) * CHAR_W + 8);
  const innerW = W - padL - PAD_R;
  const innerH = H - PAD_T - PAD_B;
  const x = (i: number) => padL + (series.length <= 1 ? innerW / 2 : (i / (series.length - 1)) * innerW);
  const y = (v: number) => PAD_T + innerH - (v / axis.max) * innerH;
  const below = (di: number, ki: number) => keys.slice(0, ki).reduce((sum, k) => sum + valueOf(series[di], k.key), 0);
  const bands = keys.map((k, ki) => {
    const top = series.map((s, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(below(i, ki) + valueOf(s, k.key))}`).join(' ');
    const bottom = series.map((_, i) => series.length - 1 - i).map((idx) => `L${x(idx)},${y(below(idx, ki))}`).join(' ');
    return { key: k.key, color: k.color, d: `${top} ${bottom} Z` };
  });
  const xTicks = [0, Math.floor((series.length - 1) / 2), series.length - 1].filter((n, i, a) => a.indexOf(n) === i);
  const ticks = axis.ticks.map((value, i) => ({ value, y: y(value), label: labels[i] }));
  return { W, H, padL, padR: PAD_R, padT: PAD_T, innerH, slotW: innerW / Math.max(series.length, 1), ticks, x, bands, xTicks, totals };
}
