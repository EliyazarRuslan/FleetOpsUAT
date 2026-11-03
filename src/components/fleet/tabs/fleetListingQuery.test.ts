import { describe, expect, it } from 'vitest';
import { assignedOnly, fleetListQuery, fleetScope } from './fleetListingQuery';

describe('assignedOnly', () => {
  it('is on for an old ?tab=fleet-listing link (the merged Active fleet listing)', () => {
    expect(assignedOnly('fleet-listing', null)).toBe(true);
  });
  it('is off by default on CCE fleet listing', () => {
    expect(assignedOnly('cce-fleet-listing', null)).toBe(false);
    expect(assignedOnly(null, null)).toBe(false);
  });
  it('follows an explicit ?assigned=', () => {
    expect(assignedOnly('cce-fleet-listing', '1')).toBe(true);
    expect(assignedOnly('fleet-listing', '0')).toBe(false);
  });
});

describe('fleetScope', () => {
  it('limits the IDLE tab to IDLE vehicles and "assigned only" to everything else', () => {
    expect(fleetScope('idle', false)).toEqual({ customer: 'IDLE' });
    expect(fleetScope('cce', true)).toEqual({ excludeCustomer: 'IDLE' });
    expect(fleetScope('cce', false)).toEqual({});
  });
});

describe('fleetListQuery', () => {
  it('omits empty filters and sends the rest', () => {
    const qs = fleetListQuery({
      scope: { excludeCustomer: 'IDLE' }, q: 'SBA', type: 'PV', svc: '', cceIs: 'ALICEHUNGYN', sort: { key: 'model', dir: 'desc' }, page: 2, limit: 50,
    });
    expect(Object.fromEntries(new URLSearchParams(qs))).toEqual({
      excludeCustomer: 'IDLE', q: 'SBA', type: 'PV', cceIs: 'ALICEHUNGYN', sort: 'model', dir: 'desc', page: '2', limit: '50',
    });
  });
  it('sends no sort when none is chosen', () => {
    const qs = fleetListQuery({ scope: {}, q: '', type: '', svc: '__none__', cceIs: '', sort: { key: '', dir: 'asc' }, page: 1, limit: 50 });
    expect(qs).toBe('svc=__none__&page=1&limit=50');
  });
});
