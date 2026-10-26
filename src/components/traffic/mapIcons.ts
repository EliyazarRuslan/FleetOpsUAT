import L from 'leaflet';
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
    html: `<div style="position:relative;width:28px;height:28px">`
      + `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:var(--color-surface-raised);border:2px solid var(--status-danger-fg);box-shadow:var(--shadow-raised);font-size:14px;line-height:1"><span class="sr-only">${escapeHtml(incidentMarkerLabel(type))}</span><span aria-hidden="true">${emoji}</span></div>`
      + `<span aria-hidden="true" style="position:absolute;left:32px;top:50%;transform:translateY(-50%);white-space:nowrap;padding:1px 6px;border-radius:var(--radius-sm);background:var(--status-danger-fg);color:var(--color-surface-raised);font-size:12px;font-weight:600;line-height:18px;box-shadow:var(--shadow-raised)">${escapeHtml(incidentShortLabel(type))}</span>`
      + `</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export const CAMERA_ICON = L.divIcon({
  className: '',
  html: `<div style="display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:var(--radius-sm);background:var(--color-charcoal);box-shadow:var(--shadow-raised);font-size:11px;line-height:1"><span class="sr-only">Traffic camera</span><span aria-hidden="true">📷</span></div>`,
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
  const fill = input.stale ? 'var(--color-neutral-500)' : 'var(--status-info-fg)';
  return L.divIcon({
    className: '',
    html: `<div style="position:absolute;left:0;top:0;transform:translate(-7px,-50%);display:flex;align-items:center;gap:4px;white-space:nowrap">`
      + `<span aria-hidden="true" style="width:14px;height:14px;flex:none;border-radius:9999px;background:${fill};border:2px solid var(--color-surface-raised);box-shadow:var(--shadow-raised)"></span>`
      + `<span class="sr-only">${escapeHtml(aria)}</span>`
      + `<span aria-hidden="true" style="padding:1px 6px;border-radius:var(--radius-sm);background:${fill};color:var(--color-surface-raised);font-size:12px;font-weight:600;line-height:18px;font-variant-numeric:tabular-nums;box-shadow:var(--shadow-raised)">${escapeHtml(text)}</span>`
      + `</div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}
