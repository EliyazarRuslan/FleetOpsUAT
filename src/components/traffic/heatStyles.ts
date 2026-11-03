// Heatmap ramp for leaflet.heat (canvas — it needs literal colours, not CSS
// vars, like the speed-band ramp in bandStyles.ts). Low activity starts in the
// info blue family and ends at --color-danger (#DC2626) for the busiest spots.
export const HEAT_GRADIENT: Readonly<Record<number, string>> = {
  0.2: '#BFDBFE',
  0.4: '#60A5FA',
  0.6: '#FBBF24',
  0.8: '#F97316',
  1: '#DC2626',
};

/** CSS gradient for the map legend, built from HEAT_GRADIENT so the two can't drift. */
export function heatGradientCss(): string {
  const stops = Object.entries(HEAT_GRADIENT)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([stop, color]) => `${color} ${Math.round(Number(stop) * 100)}%`);
  return `linear-gradient(to right, ${stops.join(', ')})`;
}
