/**
 * Incidents view URL state → API query (pure). Unknown or malformed values
 * are dropped rather than sent, so a hand-edited URL never breaks the list.
 */
import { INCIDENT_FILTER_KEYS, incidentQuerySchema, type IncidentFilterKey } from '@/lib/accidents/incidentList';

export type IncidentFilterValues = Record<IncidentFilterKey, string>;

export const NO_INCIDENT_FILTERS: IncidentFilterValues = { status: '', severity: '', claimStatus: '', from: '', to: '', q: '' };

/** Only the filters that validate, plus the page — as the list API's query string. */
export function incidentSearchParams(filters: IncidentFilterValues, page: number): URLSearchParams {
  const out = new URLSearchParams();
  for (const key of INCIDENT_FILTER_KEYS) {
    const value = filters[key].trim();
    if (value && incidentQuerySchema.shape[key].safeParse(value).success) out.set(key, value);
  }
  if (page > 1) out.set('page', String(page));
  return out;
}

/** Export link params: the same filters, never the page. */
export function incidentExportParams(filters: IncidentFilterValues): Record<string, string> {
  return Object.fromEntries(incidentSearchParams(filters, 1));
}

export const hasIncidentFilters = (filters: IncidentFilterValues): boolean => INCIDENT_FILTER_KEYS.some((k) => filters[k].trim() !== '');
