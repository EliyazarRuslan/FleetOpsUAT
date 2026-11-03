// ── Shared chart tokens ───────────────────────────────────────
// Single source of truth for chart geometry + color, extracted verbatim from
// the analytics page so every chart surface stays visually consistent. Colors
// reference CSS custom properties so a palette change in globals.css cascades
// to every chart without edits here. Raw rgb is retained only where we need to
// interpolate alpha in JS (heat grid).

import { fmtDate } from '@/lib/format/date';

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
  primary: 'var(--color-primary-dark)',          // #D48E1A — Goldbell deep
  primaryLight: 'var(--color-primary)',          // #F5A623 — Goldbell gold
  // Ink, not the charcoal surface token: chart marks/labels must flip light in
  // dark mode (#1C1C1E in light, #ECEAE6 in dark).
  charcoal: 'var(--color-ink)',
  emerald: 'var(--status-success-fg)',           // semantic success
  amber: 'var(--color-primary-dark)',            // warning → brand deep
  sky: 'var(--status-info-fg)',                  // semantic info
  red: 'var(--status-danger-fg)',                // semantic danger
  orange: 'var(--color-warning)',                // #92400E
  neutral: 'var(--color-neutral-400)',
  grid: 'var(--color-neutral-200)',
  text: 'var(--color-neutral-500)',
  /** Text on a CHART.charcoal fill (inverted tooltips). */
  onCharcoal: 'var(--color-surface-raised)',
  /** Card surface — masking fills that must match the chart background. */
  surface: 'var(--color-surface-raised)',
  /** Hover band behind the active category (Recharts Tooltip cursor). */
  cursor: 'color-mix(in srgb, var(--color-ink) 5%, transparent)',
};

// Raw rgb triplet for the primary-dark token (#D48E1A) — used only for the
// heat grid alpha ramp where `rgba()` requires channel values inline.
export const CHART_PRIMARY_RGB = '212, 142, 26';

// ── Categorical series palette ────────────────────────────────
// THE ORDER IS LOAD-BEARING. Slot 0 is the first series, slot 1 the second, and
// so on. Never cycle it, never re-sort it, never assign by rank: color follows
// the entity, so a series keeps its slot when a filter changes how many series
// are on screen and the same entity wears the same hue across every chart in a
// dashboard.
//
// Validated against the cream chart surface (#F5F0EB) with the dataviz
// six-check validator — lightness band, chroma floor, adjacent-pair CVD
// separation (worst ΔE 13.0 deutan), normal-vision floor (worst ΔE 24.5) and
// ≥3:1 contrast all pass. Re-run the validator before changing any value.
// Values live in CSS (--chart-cat-1…6 in globals.css; brighter dark-mode
// slots in dark.css) so series stay ≥3:1 on dark cards. Light hex:
// #B45309 #1D4ED8 #047857 #7C3AED #0891B2 #BE185D. Never append hex alpha to
// these — use color-mix(in srgb, <slot> N%, transparent).
export const CAT_PALETTE = [
  'var(--chart-cat-1)', 'var(--chart-cat-2)', 'var(--chart-cat-3)',
  'var(--chart-cat-4)', 'var(--chart-cat-5)', 'var(--chart-cat-6)',
] as const;

// Past the sixth slot we fold into one neutral bucket rather than inventing a
// seventh hue (see foldSeries in the reports viz helpers).
export const CAT_OTHER = CHART.neutral;
export const CAT_OTHER_LABEL = 'Other';

/**
 * Shared axis date formatter: the app date format ("9 Oct 2026") without the
 * year, so ticks stay short ("9 Oct"). SGT and month names come from the
 * shared helper, so server and client render identical labels.
 */
export function formatChartDate(iso: string): string {
  return fmtDate(iso, iso).replace(/ \d{4}$/, '');
}

/** Month axis label: "Oct 2026" (the app date format without the day). */
export function formatChartMonth(iso: string): string {
  return fmtDate(iso, iso).replace(/^\d{1,2} /, '');
}

/** Palette slot for a series index. Anything past the palette folds to neutral. */
export function seriesColor(index: number): string {
  return CAT_PALETTE[index] ?? CAT_OTHER;
}

export function statusColor(s: string): string {
  if (s === 'COMPLETED' || s === 'AVAILABLE' || s === 'APPROVED' || s === 'CLOSED') return CHART.emerald;
  if (s === 'PENDING_QC' || s === 'REPLACEMENT_OUT' || s === 'PENDING' || s === 'ONGOING' || s === 'SAFEKEEPING') return CHART.amber;
  if (s === 'IN_PROGRESS' || s === 'OPEN') return CHART.sky;
  if (s === 'CANCELLED' || s === 'WORKSHOP' || s === 'FAILED' || s === 'REJECTED' || s === 'BREAKDOWN' || s === 'OVERDUE') return CHART.red;
  if (s === 'PENDING_CLOSE' || s === 'ADDITIONAL_QUOTE') return CHART.orange;
  return CHART.neutral;
}

// Statuses statusColor() resolves to something other than the neutral fallback.
// Used to decide whether a set of slice labels is status-ish (semantic mapping)
// or an entity list (categorical palette).
const SEMANTIC_STATUSES = new Set([
  'COMPLETED', 'AVAILABLE', 'APPROVED', 'CLOSED',
  'PENDING_QC', 'REPLACEMENT_OUT', 'PENDING', 'ONGOING', 'SAFEKEEPING',
  'IN_PROGRESS', 'OPEN',
  'CANCELLED', 'WORKSHOP', 'FAILED', 'REJECTED', 'BREAKDOWN', 'OVERDUE',
  'PENDING_CLOSE', 'ADDITIONAL_QUOTE',
]);

/**
 * True when these labels are a status set rather than a list of entities —
 * status slices carry the reserved semantic colors, entities carry CAT_PALETTE.
 * Requires every label to look like a status token (SCREAMING_SNAKE) and at
 * least half of them to be ones statusColor actually maps, so a list of
 * all-caps vehicle codes doesn't get painted as statuses.
 */
export function isStatusSet(labels: readonly string[]): boolean {
  if (labels.length === 0) return false;
  if (!labels.every((l) => /^[A-Z][A-Z0-9_]*$/.test(l))) return false;
  const mapped = labels.filter((l) => SEMANTIC_STATUSES.has(l)).length;
  return mapped * 2 >= labels.length;
}
