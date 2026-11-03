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

const INCIDENT_LABEL_MAX = 18;

/** Visible text beside an incident marker: the LTA type, shortened at a word boundary when long. */
export function incidentShortLabel(type: string): string {
  const t = type.trim();
  if (!t) return 'Incident';
  if (t.length <= INCIDENT_LABEL_MAX) return t;
  const cut = t.slice(0, INCIDENT_LABEL_MAX + 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > 0 ? cut.slice(0, space) : t.slice(0, INCIDENT_LABEL_MAX)).trimEnd()}…`;
}
