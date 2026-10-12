import { CHART_LAYOUT } from './chart-tokens';
import { integerAxis } from './theme';

// Approximate advance width of the 12px axis-label font, in viewBox units.
export const CHAR_W = 6.6;

export interface LinePoint {
  date: string;
  /** null = no data that day: the line breaks instead of dropping to 0. */
  count: number | null;
}

export interface LineLayout {
  W: number;
  H: number;
  padL: number;
  innerW: number;
  innerH: number;
  ticks: { value: number; y: number; label: string }[];
  x: (i: number) => number;
  y: (v: number) => number;
  /** SVG path that lifts the pen over null points. */
  path: string;
  /** One closed area per unbroken run. */
  areas: string[];
  xTicks: number[];
}

/** Indices grouped into runs of consecutive non-null points. */
export function lineRuns(points: readonly LinePoint[]): number[][] {
  const runs: number[][] = [];
  let current: number[] = [];
  points.forEach((p, i) => {
    if (p.count === null) {
      if (current.length) runs.push(current);
      current = [];
    } else {
      current = [...current, i];
    }
  });
  if (current.length) runs.push(current);
  return runs;
}

/** Geometry for the hand-rolled line chart: integer ticks, gutter sized to the widest tick, gap-aware path. */
export function computeLineLayout(
  points: readonly LinePoint[],
  viewWidth: number | undefined,
  readTick: (value: number) => string,
): LineLayout {
  const { H, PAD_R, PAD_T, PAD_B } = CHART_LAYOUT;
  const W = viewWidth ?? CHART_LAYOUT.W;
  const axis = integerAxis(Math.max(0, ...points.map((p) => p.count ?? 0)));
  const labels = axis.ticks.map(readTick);
  const padL = Math.max(CHART_LAYOUT.PAD_L, Math.max(...labels.map((l) => l.length)) * CHAR_W + 8);
  const innerW = W - padL - PAD_R;
  const innerH = H - PAD_T - PAD_B;
  const x = (i: number) => padL + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const y = (v: number) => PAD_T + innerH - (v / axis.max) * innerH;
  const ticks = axis.ticks.map((value, i) => ({ value, y: y(value), label: labels[i] }));
  const runs = lineRuns(points);
  const runPath = (run: number[]) => run.map((i, n) => `${n === 0 ? 'M' : 'L'}${x(i)},${y(points[i].count ?? 0)}`).join(' ');
  const path = runs.map(runPath).join(' ');
  const base = PAD_T + innerH;
  const areas = runs.map((run) => `${runPath(run)} L${x(run[run.length - 1])},${base} L${x(run[0])},${base} Z`);
  const xTicks = [0, Math.floor((points.length - 1) / 2), points.length - 1].filter((n, i, a) => a.indexOf(n) === i);
  return { W, H, padL, innerW, innerH, ticks, x, y, path, areas, xTicks };
}
