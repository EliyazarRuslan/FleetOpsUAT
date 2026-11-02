import L from 'leaflet';
import { escapeHtml } from '@/lib/escapeHtml';
import './map-icons.css';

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
    html: `<div class="traffic-map-icon traffic-map-icon-incident">${emoji}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export const CAMERA_ICON = L.divIcon({
  className: '',
  html: '<div class="traffic-map-icon traffic-map-icon-camera">📷</div>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

export function fleetIcon(vehicle: string | null, stale: boolean): L.DivIcon {
  const label = vehicle?.trim() ? vehicle.trim().replace(/\s+/g, '').slice(-4).toUpperCase() : '🚗';
  return L.divIcon({
    className: '',
    html: `<div class="traffic-map-icon traffic-map-icon-fleet${stale ? ' traffic-map-icon-stale' : ''}">${escapeHtml(label)}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}
