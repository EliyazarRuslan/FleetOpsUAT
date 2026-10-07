/** Flight status as the Limousine New Job shows it — provider-neutral, so the
 *  AirLabs adapter below can be swapped without touching the UI. Times are the
 *  airport's local wall time as the provider reports it ("2026-09-29 14:05"). */

export interface FlightEnd {
  airport: string | null;
  terminal: string | null;
  gate: string | null;
  scheduled: string | null;
  estimated: string | null;
  actual: string | null;
  /** Minutes late (null when on time / unknown). */
  delayMin: number | null;
}

export interface FlightStatus {
  flight: string;
  airline: string | null;
  /** scheduled | en-route | landed | cancelled | diverted | … (provider wording). */
  status: string | null;
  departure: FlightEnd;
  arrival: FlightEnd;
  /** Baggage belt on arrival, when known. */
  baggage: string | null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/**
 * AirLabs `GET /api/v9/flight?flight_iata=…` → FlightStatus.
 * Success: `{ response: { flight_iata, dep_iata, dep_terminal, dep_gate, dep_time,
 * dep_estimated, dep_actual, dep_delayed, arr_* …, arr_baggage, status } }`.
 * Returns null when the provider has no such flight.
 */
export function parseAirLabsFlight(json: unknown): FlightStatus | null {
  const r = (json as { response?: unknown })?.response;
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  const f = r as Record<string, unknown>;
  const flight = str(f.flight_iata) ?? str(f.flight_icao);
  if (!flight) return null;
  const end = (p: 'dep' | 'arr'): FlightEnd => ({
    airport: str(f[`${p}_iata`]) ?? str(f[`${p}_icao`]),
    terminal: str(f[`${p}_terminal`]),
    gate: str(f[`${p}_gate`]),
    scheduled: str(f[`${p}_time`]),
    estimated: str(f[`${p}_estimated`]),
    actual: str(f[`${p}_actual`]),
    delayMin: num(f[`${p}_delayed`]),
  });
  return {
    flight,
    airline: str(f.airline_name) ?? str(f.airline_iata),
    status: str(f.status),
    departure: end('dep'),
    arrival: end('arr'),
    baggage: str(f.arr_baggage),
  };
}

/** The provider's own error message, if the body is an error. */
export function airLabsError(json: unknown): string | null {
  const e = (json as { error?: { message?: unknown } })?.error;
  return e ? (str(e.message) ?? 'Flight lookup failed') : null;
}

/** Best-known time for one end: actual → estimated → scheduled. */
export function bestTime(e: FlightEnd): { time: string; kind: 'Actual' | 'Estimated' | 'Scheduled' } | null {
  if (e.actual) return { time: e.actual, kind: 'Actual' };
  if (e.estimated) return { time: e.estimated, kind: 'Estimated' };
  if (e.scheduled) return { time: e.scheduled, kind: 'Scheduled' };
  return null;
}
