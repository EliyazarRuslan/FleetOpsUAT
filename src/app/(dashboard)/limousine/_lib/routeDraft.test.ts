import { describe, expect, it } from 'vitest';
import type { RouteStep } from './newJob';
import { canCreateRouteStep, etaText, newRouteStep, routeDraftOf, routeOfDraft, routeStepsOf, scheduleValidity, type RouteDraft, type RouteLocationInput } from './routeDraft';

const step = (over: Partial<RouteStep>): RouteStep => ({
  id: 's', type: 'Pickup', locationType: 'Address', pickupDate: '', pickupTime: '', dropoffTime: '',
  description: '', postal: '', street: '', airportName: '', flight: '', eta: '', notes: '', ...over,
});
const loc = (over: Partial<RouteLocationInput> = {}): RouteLocationInput => ({
  locationType: 'Address', description: '', postal: '', street: '', airportName: '', flight: '', notes: '', ...over,
});
const draft = (over: Partial<RouteDraft> = {}): RouteDraft => ({ serviceType: 'Transfer', pickupDate: '', pickupTime: '', dropoffTime: '', steps: [], ...over });

describe('routeDraftOf', () => {
  it('starts blank as a Transfer', () => {
    expect(routeDraftOf()).toEqual(draft());
  });

  it('takes the schedule from the first located step and the last dropoff time', () => {
    const steps = [
      step({ id: 'w', type: 'Wait', pickupDate: '2026-01-01', pickupTime: '0700' }),
      step({ id: 'a', pickupDate: '2026-01-02', pickupTime: '0900', dropoffTime: '1000' }),
      step({ id: 'b', type: 'Drop-off', dropoffTime: '1100' }),
      step({ id: 'c', type: 'Drop-off' }),
    ];
    expect(routeDraftOf({ serviceType: 'Disposal', steps })).toEqual({
      serviceType: 'Disposal', pickupDate: '2026-01-02', pickupTime: '0900', dropoffTime: '1100', steps,
    });
  });
});

describe('routeStepsOf', () => {
  it('keeps a Disposal route as created', () => {
    const steps = [step({ type: 'Wait' }), step({ type: 'Stop' })];
    expect(routeStepsOf(draft({ serviceType: 'Disposal', steps }))).toBe(steps);
  });

  it('gives a Transfer the job schedule: no Waits, Stops as Pickups, DO time on the last step only', () => {
    const d = draft({
      pickupDate: '2026-02-03', pickupTime: '0830', dropoffTime: '0930',
      steps: [step({ id: 'a' }), step({ id: 'w', type: 'Wait' }), step({ id: 'b', type: 'Stop' }), step({ id: 'c', type: 'Drop-off' })],
    });
    expect(routeStepsOf(d).map((s) => [s.id, s.type, s.pickupDate, s.pickupTime, s.dropoffTime])).toEqual([
      ['a', 'Pickup', '2026-02-03', '0830', ''],
      ['b', 'Pickup', '2026-02-03', '0830', ''],
      ['c', 'Drop-off', '2026-02-03', '0830', '0930'],
    ]);
    expect(routeOfDraft(d).serviceType).toBe('Transfer');
  });
});

describe('scheduleValidity', () => {
  it('needs an HHMM PU time; DO time is optional', () => {
    expect(scheduleValidity({ pickupTime: '0930', dropoffTime: '' })).toEqual({ pickupTimeValid: true, dropoffTimeValid: true });
    expect(scheduleValidity({ pickupTime: '2460', dropoffTime: '2400' })).toEqual({ pickupTimeValid: false, dropoffTimeValid: false });
  });
});

describe('canCreateRouteStep', () => {
  it('needs a location', () => {
    expect(canCreateRouteStep(draft(), loc())).toBe(false);
    expect(canCreateRouteStep(draft(), loc({ street: ' 1 Road ' }))).toBe(true);
    expect(canCreateRouteStep(draft(), loc({ locationType: 'Airport', airportName: 'Changi' }))).toBe(false);
    expect(canCreateRouteStep(draft(), loc({ locationType: 'Airport', airportName: 'Changi', flight: 'SQ1' }))).toBe(true);
  });

  it('a Disposal step needs its PU date and a valid schedule', () => {
    const d = draft({ serviceType: 'Disposal' });
    expect(canCreateRouteStep(d, loc({ postal: '123456' }))).toBe(false);
    expect(canCreateRouteStep({ ...d, pickupDate: '2026-01-01', pickupTime: '0900' }, loc({ postal: '123456' }))).toBe(true);
    expect(canCreateRouteStep({ ...d, pickupDate: '2026-01-01', pickupTime: '0900', dropoffTime: '99' }, loc({ postal: '123456' }))).toBe(false);
  });
});

describe('newRouteStep', () => {
  it('trims the typed location and takes the schedule', () => {
    const s = newRouteStep('id1', 'Stop', draft({ pickupDate: 'd', pickupTime: '0100', dropoffTime: '0200' }), loc({ description: ' Hotel ', notes: ' n ' }), '10:00 (Scheduled)');
    expect(s).toMatchObject({ id: 'id1', type: 'Stop', pickupDate: 'd', pickupTime: '0100', dropoffTime: '0200', description: 'Hotel', notes: 'n', eta: '10:00 (Scheduled)' });
  });
});

describe('etaText', () => {
  it('describes the lookup state', () => {
    expect(etaText({ flightNo: 'SQ1', settled: false, fetching: false, arrival: null })).toBe('Waiting for flight number…');
    expect(etaText({ flightNo: 'SQ1', settled: true, fetching: true, arrival: null })).toBe('Looking up…');
    expect(etaText({ flightNo: 'SQ1', settled: true, fetching: false, arrival: { time: '10:00', kind: 'Estimated' } })).toBe('10:00 (Estimated)');
    expect(etaText({ flightNo: 'SQ1', settled: true, fetching: false, arrival: null })).toBe('No ETA available');
    expect(etaText({ flightNo: '', settled: true, fetching: false, arrival: null })).toBe('—');
  });
});
