import { describe, expect, it } from 'vitest';
import { airLabsError, bestTime, parseAirLabsFlight } from './flightStatus';

const sample = {
  response: {
    flight_iata: 'SQ321', airline_iata: 'SQ', airline_name: 'Singapore Airlines', status: 'en-route',
    dep_iata: 'LHR', dep_terminal: '2', dep_gate: 'B42', dep_time: '2026-09-28 22:05', dep_actual: '2026-09-28 22:31', dep_delayed: 26,
    arr_iata: 'SIN', arr_terminal: '3', arr_gate: null, arr_time: '2026-09-29 18:15', arr_estimated: '2026-09-29 18:32', arr_delayed: 17,
    arr_baggage: '45',
  },
};

describe('parseAirLabsFlight', () => {
  it('maps both ends, delays and baggage', () => {
    const f = parseAirLabsFlight(sample)!;
    expect(f.flight).toBe('SQ321');
    expect(f.airline).toBe('Singapore Airlines');
    expect(f.status).toBe('en-route');
    expect(f.departure).toEqual({ airport: 'LHR', terminal: '2', gate: 'B42', scheduled: '2026-09-28 22:05', estimated: null, actual: '2026-09-28 22:31', delayMin: 26 });
    expect(f.arrival).toMatchObject({ airport: 'SIN', terminal: '3', gate: null, estimated: '2026-09-29 18:32', delayMin: 17 });
    expect(f.baggage).toBe('45');
  });

  it('is null when there is no flight in the response', () => {
    expect(parseAirLabsFlight({ response: [] })).toBeNull();
    expect(parseAirLabsFlight({ response: {} })).toBeNull();
    expect(parseAirLabsFlight({ error: { message: 'Flight not found' } })).toBeNull();
    expect(parseAirLabsFlight(null)).toBeNull();
  });
});

describe('airLabsError', () => {
  it('surfaces the provider message', () => {
    expect(airLabsError({ error: { message: 'Invalid API key', code: 'unknown_api_key' } })).toBe('Invalid API key');
    expect(airLabsError(sample)).toBeNull();
  });
});

describe('bestTime', () => {
  it('prefers actual, then estimated, then scheduled', () => {
    const f = parseAirLabsFlight(sample)!;
    expect(bestTime(f.departure)).toEqual({ time: '2026-09-28 22:31', kind: 'Actual' });
    expect(bestTime(f.arrival)).toEqual({ time: '2026-09-29 18:32', kind: 'Estimated' });
    expect(bestTime({ ...f.arrival, estimated: null })).toEqual({ time: '2026-09-29 18:15', kind: 'Scheduled' });
  });
});
