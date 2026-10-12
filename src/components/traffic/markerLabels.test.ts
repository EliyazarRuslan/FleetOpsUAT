import { describe, expect, it } from 'vitest';
import { escapeHtml, fleetMarkerLabel, incidentMarkerLabel, incidentShortLabel } from './markerLabels';

describe('escapeHtml', () => {
  it('neutralises markup characters', () => {
    expect(escapeHtml(`<img src=x onerror="a('b')">&`)).toBe('&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
  });
});

describe('fleetMarkerLabel', () => {
  it('shows the plate and the driver first name, and reads out the full detail', () => {
    const label = fleetMarkerLabel({ vehicle: 'SLA 1234 A', userName: 'Ahmad bin Ali', ageMin: 3, stale: false });
    expect(label.text).toBe('SLA1234A · Ahmad');
    expect(label.aria).toBe('Ahmad bin Ali, vehicle SLA1234A, updated 3 min ago');
  });
  it('falls back to the driver alone, and says when the position is stale or fresh', () => {
    expect(fleetMarkerLabel({ vehicle: null, userName: 'Tan', ageMin: 0, stale: false })).toEqual({ text: 'Tan', aria: 'Tan, no vehicle, updated just now' });
    expect(fleetMarkerLabel({ vehicle: 'SKA1', userName: '', ageMin: 25, stale: true }).aria).toBe('Field staff, vehicle SKA1, last seen 25 min ago');
  });
  it('never returns an empty visible label', () => {
    expect(fleetMarkerLabel({ vehicle: '  ', userName: ' ', ageMin: 1, stale: false }).text).toBe('Field staff');
  });
});

describe('incidentMarkerLabel', () => {
  it('names the incident type', () => {
    expect(incidentMarkerLabel('Accident')).toBe('Incident: Accident');
    expect(incidentMarkerLabel('')).toBe('Incident');
  });
});

describe('incidentShortLabel', () => {
  it('shows the incident type as the visible marker text', () => {
    expect(incidentShortLabel('Vehicle breakdown')).toBe('Vehicle breakdown');
    expect(incidentShortLabel('  ')).toBe('Incident');
  });
  it('shortens very long types', () => {
    expect(incidentShortLabel('Unattended vehicle blocking two lanes')).toBe('Unattended vehicle…');
  });
});
