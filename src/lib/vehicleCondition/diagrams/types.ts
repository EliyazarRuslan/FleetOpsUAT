import type { DiagramType, DiagramView } from '../types';

/** A tappable region of a view, as a polygon in normalised 0–1 view space. */
export interface DiagramZone {
  id: string;
  label: string;
  polygon: ReadonlyArray<readonly [number, number]>;
}

/**
 * One drawn view. `paths` are absolute SVG path strings (M/L/C/Q/A/Z only) in
 * viewBox units — the single source for the mobile SVG and the PDF
 * (pdf-lib `drawSvgPath`). `paths[0]` is always the body outline (fillable);
 * the rest are detail strokes.
 */
export interface DiagramViewDef {
  view: DiagramView;
  viewBox: { w: number; h: number };
  paths: readonly string[];
  zones: readonly DiagramZone[];
}

export interface DiagramDef {
  type: DiagramType;
  label: string;
  views: Record<DiagramView, DiagramViewDef>;
}
