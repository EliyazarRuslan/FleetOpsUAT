// LTA SpeedBand 1 (0–9 km/h) → 8 (≥70 km/h). The endpoints match the original danger and success colours.
// Leaflet writes each colour directly to the SVG stroke attribute. Keep all
// eight stops literal so the map and legend share the same scale in every look.
export const BAND_COLORS: Record<number, string> = {
  1: '#DC2626', 2: '#EF4444', 3: '#F59E0B', 4: '#FBBF24', // polish-allow:colour-literal Fixed Leaflet speed bands match the traffic legend
  5: '#A3E635', 6: '#4ADE80', 7: '#22C55E', 8: '#15803D',
};

export interface BandPathOptions {
  color: string;
  weight: number;
  opacity: number;
}

// Stable per-band path options — same reference every render so react-leaflet
// doesn't re-style every Polyline on each poll. Congested links thick/opaque.
export const BAND_PATH_OPTIONS: Record<number, BandPathOptions> = Object.fromEntries(
  Array.from({ length: 8 }, (_, idx) => {
    const band = idx + 1;
    return [band, {
      color: BAND_COLORS[band],
      weight: band <= 2 ? 5 : band <= 4 ? 4 : 2.5,
      opacity: band <= 4 ? 0.9 : 0.55,
    }];
  }),
);

export const FALLBACK_PATH_OPTIONS: BandPathOptions = { color: '#9ca3af', weight: 2.5, opacity: 0.55 }; // polish-allow:colour-literal Unknown speed retains a distinct grey map stroke
