// ── Shared chart tokens ───────────────────────────────────────
// Single source of truth for chart geometry + color, extracted verbatim from
// the analytics page so every chart surface stays visually consistent. Colors
// reference CSS custom properties so a palette change in globals.css cascades
// to every chart without edits here. Raw rgb is retained only where we need to
// interpolate alpha in JS (heat grid).

// ── Chart layout tokens ───────────────────────────────────────
// Single source of truth for inner SVG geometry. Keep values aligned with
// design-system spacing so future tweaks stay uniform across charts.
export const CHART_LAYOUT = {
  W: 560,        // Line chart viewBox width
  H: 180,        // Line chart viewBox height
  PAD_L: 32,     // Left padding — room for Y-axis value labels
  PAD_R: 12,     // Right padding — trailing air
  PAD_T: 16,     // Top padding — clearance above peak line
  PAD_B: 24,     // Bottom padding — room for X-axis date labels
} as const;

// Minimum legible SVG text size (design-system floor).
export const CHART_TEXT_MIN = 12;

// ── Tokens (sourced from globals.css @theme brand palette) ────
// Color strings use CSS custom properties so a palette change in
// globals.css cascades to every chart without edits here. Raw rgb is
// retained only where we need to interpolate alpha in JS (heat grid).
export const CHART = {
  primary: 'var(--color-primary-dark)',          // #DCAE2C — Goldbell deep
  primaryLight: 'var(--color-primary)',          // #F8B324 — Goldbell gold
  charcoal: 'var(--color-charcoal)',             // #0e0e10
  emerald: 'var(--status-success-fg)',           // semantic success
  amber: 'var(--color-primary-dark)',            // warning → brand deep
  sky: 'var(--status-info-fg)',                  // semantic info
  red: 'var(--status-danger-fg)',                // semantic danger
  orange: 'var(--color-warning)',                // #B7791F
  neutral: 'var(--color-neutral-400)',
  grid: 'var(--color-neutral-200)',
  text: 'var(--color-neutral-500)',
};

// Raw rgb triplet for the primary-dark token — used only for the heat grid
// alpha ramp where `rgba()` requires channel values inline.
export const CHART_PRIMARY_RGB = '220, 174, 44';

export function statusColor(s: string): string {
  if (s === 'COMPLETED' || s === 'AVAILABLE') return CHART.emerald;
  if (s === 'PENDING_QC' || s === 'REPLACEMENT_OUT') return CHART.amber;
  if (s === 'IN_PROGRESS') return CHART.sky;
  if (s === 'CANCELLED' || s === 'WORKSHOP') return CHART.red;
  if (s === 'PENDING_CLOSE') return CHART.orange;
  return CHART.neutral;
}
