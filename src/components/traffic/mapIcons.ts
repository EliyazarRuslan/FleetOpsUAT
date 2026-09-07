import L from 'leaflet';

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
