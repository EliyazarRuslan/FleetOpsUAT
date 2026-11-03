import L from 'leaflet';
import './map-icons.css';
import { escapeHtml, fleetMarkerLabel, incidentMarkerLabel, incidentShortLabel, type FleetLabelInput } from './markerLabels';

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

/** Incident: emoji badge on the exact spot with the incident type as a visible text label beside it. */
export function incidentIcon(type: string): L.DivIcon {
  const emoji = INCIDENT_EMOJI[type] ?? '⚠️';
  return L.divIcon({
    className: '',
    // Classes, not style attributes: the strict CSP sets style-src-attr 'none'.
    html: `<div class="traffic-map-incident">`
      + `<div class="traffic-map-icon traffic-map-icon-incident"><span class="sr-only">${escapeHtml(incidentMarkerLabel(type))}</span><span aria-hidden="true">${emoji}</span></div>`
      + `<span aria-hidden="true" class="traffic-map-incident-label">${escapeHtml(incidentShortLabel(type))}</span>`
      + `</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export const CAMERA_ICON = L.divIcon({
  className: '',
  html: '<div class="traffic-map-icon traffic-map-icon-camera"><span class="sr-only">Traffic camera</span><span aria-hidden="true">📷</span></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

/**
 * Field-staff marker: a dot on the exact position with a visible label
 * (plate · driver) beside it, and the full detail for screen readers. Stale
 * positions turn slate instead of fading, so the label keeps its contrast.
 */
export function fleetIcon(input: FleetLabelInput): L.DivIcon {
  const { text, aria } = fleetMarkerLabel(input);
  return L.divIcon({
    className: '',
    html: `<div class="traffic-map-fleet${input.stale ? ' traffic-map-fleet-stale' : ''}">`
      + `<span aria-hidden="true" class="traffic-map-fleet-dot"></span>`
      + `<span class="sr-only">${escapeHtml(aria)}</span>`
      + `<span aria-hidden="true" class="traffic-map-fleet-label">${escapeHtml(text)}</span>`
      + `</div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}
