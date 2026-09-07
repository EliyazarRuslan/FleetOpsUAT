// LTA SpeedBand 1 (0–9 km/h) → 8 (≥70 km/h). The ramp endpoints are the design
// tokens — band 1 is --color-danger (#DC2626) and band 8 is --color-success
// (#15803D). The six interpolated stops stay literal: Leaflet writes these
// straight onto the SVG stroke attribute, so they can't be var() references.
export const BAND_COLORS: Record<number, string> = {
  1: '#DC2626', 2: '#EF4444', 3: '#F59E0B', 4: '#FBBF24',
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

export const FALLBACK_PATH_OPTIONS: BandPathOptions = { color: '#9ca3af', weight: 2.5, opacity: 0.55 };
