import { describe, expect, it } from 'vitest';
import { hasIncidentFilters, incidentExportParams, incidentSearchParams, NO_INCIDENT_FILTERS } from './incidentFilters';

describe('incidentSearchParams', () => {
  it('keeps valid filters and the page; drops junk', () => {
    const f = { ...NO_INCIDENT_FILTERS, status: 'OPEN', severity: 'HUGE', from: '2026-10-01', to: '01/10/2026', q: ' SBA ' };
    expect(incidentSearchParams(f, 3).toString()).toBe('status=OPEN&from=2026-10-01&q=SBA&page=3');
    expect(incidentSearchParams(NO_INCIDENT_FILTERS, 1).toString()).toBe('');
  });

  it('export carries the filters, never the page', () => {
    expect(incidentExportParams({ ...NO_INCIDENT_FILTERS, claimStatus: 'DISPUTED' })).toEqual({ claimStatus: 'DISPUTED' });
  });

  it('knows when any filter is on', () => {
    expect(hasIncidentFilters(NO_INCIDENT_FILTERS)).toBe(false);
    expect(hasIncidentFilters({ ...NO_INCIDENT_FILTERS, to: '2026-10-31' })).toBe(true);
  });
});
