/**
 * Wallboard fit for TV mode: the band is zoomed up for a far-away screen,
 * then shrunk (never below MIN_SCALE) when it would still run past the
 * bottom edge, so one band always fits one screen without scrolling.
 */

/** Width the dashboard is designed at; wider screens zoom up from here. */
const DESIGN_WIDTH = 1440;
const MAX_ZOOM = 1.6;
const MIN_SCALE = 0.4;

/** Type/layout zoom for a stage `width` px wide — 1 up to the design width, up to 1.6× beyond. */
export function tvZoom(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return 1;
  return Math.min(MAX_ZOOM, Math.max(1, width / DESIGN_WIDTH));
}

/** Shrink factor so a `contentHeight` band fits `availableHeight`; 1 when it already fits. */
export function tvScale(availableHeight: number, contentHeight: number): number {
  if (!(contentHeight > 0) || !(availableHeight > 0)) return 1;
  return Math.max(MIN_SCALE, Math.min(1, availableHeight / contentHeight));
}
