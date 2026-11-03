export interface FitTabsInput {
  /** Measured width of each tab, in order. Empty before the first measurement. */
  widths: number[];
  /** Width of the tab track. */
  available: number;
  /** Width of the "More" trigger. */
  moreWidth: number;
  gap: number;
  activeIndex: number;
  /** Tab count, used before widths are measured. */
  count?: number;
}

export interface FitTabsResult {
  visible: number[];
  overflow: number[];
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

function totalWidth(widths: number[], count: number, gap: number): number {
  let sum = 0;
  for (let i = 0; i < count; i++) sum += widths[i];
  return sum + gap * Math.max(0, count - 1);
}

/** Largest k such that the first k tabs plus the More trigger fit. Always ≥ 1. */
function fittingCount(widths: number[], available: number, moreWidth: number, gap: number): number {
  let k = widths.length - 1;
  while (k > 1 && totalWidth(widths, k, gap) + gap + moreWidth > available) k--;
  return Math.max(1, k);
}

/**
 * How many leading tabs (at most `max`) still fit beside the active tab and the
 * More trigger. The active tab can be wider than the slot it takes over.
 */
function leadingCountBeside(widths: number[], activeIndex: number, max: number, available: number, moreWidth: number, gap: number): number {
  const reserved = widths[activeIndex] + gap + moreWidth;
  let lead = max;
  while (lead > 0 && totalWidth(widths, lead, gap) + gap + reserved > available) lead--;
  return lead;
}

/**
 * Split tabs into the ones shown inline and the ones collapsed into "More".
 * The active tab is always inline: if it would overflow, it takes the last
 * inline slot.
 */
export function fitTabs({ widths, available, moreWidth, gap, activeIndex, count }: FitTabsInput): FitTabsResult {
  const n = widths.length || count || 0;
  if (widths.length === 0 || available <= 0 || totalWidth(widths, widths.length, gap) <= available) {
    return { visible: range(n), overflow: [] };
  }
  const k = fittingCount(widths, available, moreWidth, gap);
  const visible = activeIndex < k ? range(k) : [...range(leadingCountBeside(widths, activeIndex, k - 1, available, moreWidth, gap)), activeIndex];
  const shown = new Set(visible);
  return { visible, overflow: range(n).filter((i) => !shown.has(i)) };
}
