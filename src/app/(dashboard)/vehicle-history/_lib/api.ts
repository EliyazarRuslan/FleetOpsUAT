import { serializeTypes, type TypeFilterState } from './typeFilter';
import type {
  ApiEnvelope,
  VehicleHistoryPage,
  VehicleHistorySummary,
  VehicleSuggestion,
} from './types';

const BASE = '/api/vehicle-history';

async function getEnvelope<T>(url: string, whatFailed: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
    throw new Error(body?.error ?? `${whatFailed} (${response.status})`);
  }
  const body = (await response.json()) as ApiEnvelope<T>;
  if (!body.success || body.data === undefined) {
    throw new Error(body.error ?? whatFailed);
  }
  return body.data;
}

export function fetchSummary(vehicle: string): Promise<VehicleHistorySummary> {
  const query = new URLSearchParams({ vehicle });
  return getEnvelope<VehicleHistorySummary>(`${BASE}/summary?${query}`, "Couldn't load this vehicle");
}

export interface EventPageQuery {
  vehicle: string;
  since: string | null;
  /** Exclusive cursor — the newest timestamp already shown. */
  before: string | null;
  types: TypeFilterState;
}

export function buildEventQuery({ vehicle, since, before, types }: EventPageQuery): URLSearchParams {
  const query = new URLSearchParams({ vehicle });
  if (since) query.set('since', since);
  if (before) query.set('before', before);
  const csv = serializeTypes(types);
  if (csv) query.set('types', csv);
  return query;
}

export function fetchEventPage(params: EventPageQuery): Promise<VehicleHistoryPage> {
  return getEnvelope<VehicleHistoryPage>(`${BASE}?${buildEventQuery(params)}`, "Couldn't load this history");
}

export function fetchSuggestions(q: string): Promise<VehicleSuggestion[]> {
  const query = new URLSearchParams({ q });
  return getEnvelope<VehicleSuggestion[]>(`${BASE}/suggest?${query}`, 'Plate search failed');
}

/**
 * Fetch the history workbook and hand it to the browser. Mirrors the reports
 * download helper so both surfaces surface the server's own error message.
 */
export async function downloadHistoryWorkbook(
  vehicle: string,
  since: string | null,
  types: TypeFilterState,
  before: string | null = null,
): Promise<void> {
  const query = new URLSearchParams({ vehicle });
  if (since) query.set('since', since);
  if (before) query.set('before', before);
  const csv = serializeTypes(types);
  if (csv) query.set('types', csv);

  const response = await fetch(`${BASE}/export?${query}`);
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Download failed (${response.status})`);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `fleetops-vehicle-history-${vehicle}.xlsx`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
