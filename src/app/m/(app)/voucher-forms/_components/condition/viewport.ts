// Zoom / pan maths for the diagram canvas. The SVG's viewBox IS the visible
// window, so pins (an HTML layer) stay a constant size and client → diagram
// conversion stays exact through getScreenCTM. Pure — no DOM.

export const MIN_SCALE = 1;
/** Five views share the sheet, so a close-up needs more than a single view did. */
export const MAX_SCALE = 6;

/** Zoom state: scale 1–6 and the visible window's centre in normalised (0–1) diagram space. */
export interface Viewport {
  scale: number;
  cx: number;
  cy: number;
}

export const IDENTITY: Viewport = { scale: 1, cx: 0.5, cy: 0.5 };

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Keep the window inside the diagram and the scale in range. */
export function clampViewport(vp: Viewport): Viewport {
  const scale = clamp(Number.isFinite(vp.scale) ? vp.scale : 1, MIN_SCALE, MAX_SCALE);
  const half = 0.5 / scale;
  return { scale, cx: clamp(vp.cx, half, 1 - half), cy: clamp(vp.cy, half, 1 - half) };
}

/** Visible window in viewBox units (what the SVG `viewBox` attribute gets). */
export function visibleBox(viewBox: { w: number; h: number }, vp: Viewport): Box {
  const { scale, cx, cy } = clampViewport(vp);
  const w = viewBox.w / scale;
  const h = viewBox.h / scale;
  return { x: cx * viewBox.w - w / 2, y: cy * viewBox.h - h / 2, w, h };
}

/** Where a normalised diagram point sits inside the visible window, as 0–1 fractions (may fall outside). */
export function projectToWindow(vp: Viewport, x: number, y: number): { fx: number; fy: number } {
  const { scale, cx, cy } = clampViewport(vp);
  return { fx: (x - cx) * scale + 0.5, fy: (y - cy) * scale + 0.5 };
}

/** Inverse of {@link projectToWindow}: window fraction → normalised diagram point. */
export function windowToDiagram(vp: Viewport, fx: number, fy: number): { x: number; y: number } {
  const { scale, cx, cy } = clampViewport(vp);
  return { x: cx + (fx - 0.5) / scale, y: cy + (fy - 0.5) / scale };
}

/**
 * Pinch step: `anchor` (normalised diagram point grabbed at pinch start) stays
 * under the fingers' midpoint `(fx, fy)` (window fractions) at the new scale.
 */
export function pinchTo(anchor: { x: number; y: number }, scale: number, fx: number, fy: number): Viewport {
  const s = clamp(scale, MIN_SCALE, MAX_SCALE);
  return clampViewport({ scale: s, cx: anchor.x - (fx - 0.5) / s, cy: anchor.y - (fy - 0.5) / s });
}

/** One-finger pan by a pixel delta over a window `widthPx × heightPx`. */
export function panBy(vp: Viewport, dxPx: number, dyPx: number, widthPx: number, heightPx: number): Viewport {
  if (widthPx <= 0 || heightPx <= 0) return vp;
  return clampViewport({
    scale: vp.scale,
    cx: vp.cx - dxPx / (widthPx * vp.scale),
    cy: vp.cy - dyPx / (heightPx * vp.scale),
  });
}

/**
 * Client point → normalised diagram point. Uses the SVG's screen CTM inverse
 * (exact through the viewBox window); falls back to the bounding box + the
 * window when no CTM is available (jsdom, detached nodes).
 */
export function clientToDiagram(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  viewBox: { w: number; h: number },
  vp: Viewport,
): { x: number; y: number } {
  const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
  if (ctm && typeof DOMPoint !== 'undefined') {
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: p.x / viewBox.w, y: p.y / viewBox.h };
  }
  const rect = svg.getBoundingClientRect();
  const fx = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
  const fy = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
  return windowToDiagram(vp, fx, fy);
}
