import L from 'leaflet';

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

const INCIDENT_EMOJI: Record<string, string> = {
  'Accident': '💥',
  'Vehicle breakdown': '🚗',
  'Roadwork': '🚧',
  'Road Block': '🚫',
  'Heavy Traffic': '🐌',
  'Obstacle': '⚠️',
  'Flooding': '🌊',
  'Fire': '🔥',
};

export function incidentIcon(type: string): L.DivIcon {
  const emoji = INCIDENT_EMOJI[type] ?? '⚠️';
  return L.divIcon({
    className: '',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#fff;border:2px solid #dc2626;box-shadow:0 1px 4px rgba(0,0,0,.3);font-size:14px;line-height:1">${emoji}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export const CAMERA_ICON = L.divIcon({
  className: '',
  html: `<div style="display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;background:#1f2937;box-shadow:0 1px 3px rgba(0,0,0,.3);font-size:11px;line-height:1">📷</div>`,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

export function fleetIcon(vehicle: string | null, stale: boolean): L.DivIcon {
  const label = vehicle?.trim() ? vehicle.trim().replace(/\s+/g, '').slice(-4).toUpperCase() : '🚗';
  return L.divIcon({
    className: '',
    html: `<div style="display:flex;align-items:center;justify-content:center;min-width:30px;height:30px;padding:0 4px;border-radius:9999px;background:#1d4ed8;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);color:#fff;font-size:9px;font-weight:700;line-height:1;letter-spacing:.02em;opacity:${stale ? 0.5 : 1}">${label}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}
