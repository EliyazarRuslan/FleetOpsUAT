/**
 * Text for Traffic map markers. Leaflet divIcons take raw HTML, so every value
 * that comes from the feed goes through escapeHtml before it reaches the icon.
 */

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

export interface FleetLabelInput {
  vehicle: string | null;
  userName: string;
  ageMin: number;
  stale: boolean;
}

/**
 * Visible label (plate · driver first name) and the full screen-reader label
 * for a field-staff marker.
 */
export function fleetMarkerLabel({ vehicle, userName, ageMin, stale }: FleetLabelInput): { text: string; aria: string } {
  const plate = vehicle?.trim() ? vehicle.replace(/\s+/g, '').toUpperCase() : '';
  const name = userName.trim();
  const firstName = name.split(/\s+/)[0] ?? '';
  const text = [plate, firstName].filter(Boolean).join(' · ') || 'Field staff';
  const when = ageMin === 0 ? 'updated just now' : `${stale ? 'last seen' : 'updated'} ${ageMin} min ago`;
  const aria = `${name || 'Field staff'}, ${plate ? `vehicle ${plate}` : 'no vehicle'}, ${when}`;
  return { text, aria };
}

/** Screen-reader label for an incident marker (its icon is an emoji). */
export function incidentMarkerLabel(type: string): string {
  return type.trim() ? `Incident: ${type.trim()}` : 'Incident';
}
