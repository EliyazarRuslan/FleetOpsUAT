import { describe, it, expect } from 'vitest';
import {
  parsePublicHosts,
  requestHostCandidates,
  matchedPublicHost,
  isPublicMobileHost,
  publicHostDecision,
} from './public-host';

describe('parsePublicHosts', () => {
  it('splits, trims, lowercases and drops blanks', () => {
    expect([...parsePublicHosts(' Fleetops-M.goldbell.com.sg , ,fleetops-mobile.internal ')]).toEqual([
      'fleetops-m.goldbell.com.sg',
      'fleetops-mobile.internal',
    ]);
  });
  it('returns an empty set for undefined / empty', () => {
    expect(parsePublicHosts(undefined).size).toBe(0);
    expect(parsePublicHosts('').size).toBe(0);
  });
});

describe('requestHostCandidates', () => {
  it('lists every X-Forwarded-Host hop, in order, followed by Host — trimmed, lowercased, port stripped', () => {
    const h = new Headers({ host: 'A:4010', 'x-forwarded-host': 'b, C:443' });
    expect(requestHostCandidates(h)).toEqual(['b', 'c', 'a']);
  });
});

describe('matchedPublicHost', () => {
  const hosts = parsePublicHosts('fleetops-m.goldbell.com.sg');
  it('returns null when no public hosts are configured', () => {
    expect(matchedPublicHost(new Headers({ host: 'fleetops-m.goldbell.com.sg' }), new Set())).toBeNull();
  });
  it('returns the configured host when only Host matches and X-Forwarded-Host is an unlisted value', () => {
    const h = new Headers({ host: 'fleetops-m.goldbell.com.sg', 'x-forwarded-host': 'not-listed.example' });
    expect(matchedPublicHost(h, hosts)).toBe('fleetops-m.goldbell.com.sg');
  });
  it('returns the configured host when it appears as the 2nd X-Forwarded-Host hop', () => {
    const h = new Headers({ host: 'localhost:4010', 'x-forwarded-host': 'evil.example, fleetops-m.goldbell.com.sg' });
    expect(matchedPublicHost(h, hosts)).toBe('fleetops-m.goldbell.com.sg');
  });
  it('returns null when nothing matches', () => {
    expect(matchedPublicHost(new Headers({ host: '10.88.0.69:4010' }), hosts)).toBeNull();
  });
});

describe('isPublicMobileHost', () => {
  const hosts = parsePublicHosts('fleetops-m.goldbell.com.sg');
  it('is false when no public hosts are configured', () => {
    expect(isPublicMobileHost(new Headers({ host: 'fleetops-m.goldbell.com.sg' }), new Set())).toBe(false);
  });
  it('matches the configured host', () => {
    expect(isPublicMobileHost(new Headers({ host: 'fleetops-m.goldbell.com.sg:443' }), hosts)).toBe(true);
  });
  it('does not match LAN hosts', () => {
    expect(isPublicMobileHost(new Headers({ host: '10.88.0.69:4010' }), hosts)).toBe(false);
  });
  it('cannot be defeated by an unlisted X-Forwarded-Host when Host is the public hostname', () => {
    const h = new Headers({ host: 'fleetops-m.goldbell.com.sg', 'x-forwarded-host': 'evil.example' });
    expect(isPublicMobileHost(h, hosts)).toBe(true);
  });
});

describe('publicHostDecision', () => {
  const allow = [
    '/api/vitals',
    '/m',
    '/m/assignments',
    '/m/login',
    '/api/mobile/reports',
    '/api/mobile/auth/from-web',
    '/api/mobile/auth/sso',
    '/api/auth/login',
    '/api/auth/logout',
    '/api/auth/sso',
    '/api/auth/sso/callback',
    '/api/fleet/vehicle-lookup',
    '/api/lta-inspections',
    '/api/lta-inspections/SGX1234A',
    '/uploads/breakdown/abc/photo.jpg',
    '/uploads/clips/evidence.mp4',
    '/api/media/breakdown/abc/photo.jpg',
    '/_next/static/chunks/main.js',
    '/sw.js',
    '/sw-replay.js',
    '/manifest.webmanifest',
    '/favicon.ico',
    '/goldbell-group-logo.svg',
    '/uploads/x/y.jpeg',
    // Vendor quotation portal — workshops log in from the internet like CCRs.
    '/v',
    '/v/login',
    '/v/password',
    '/v/jobs/wj1',
    '/api/vendor/auth/login',
    '/api/vendor/jobs',
    '/api/vendor/jobs/wj1/photos/0',
    '/api/vendor/quotations/9/estimated-ready',
  ];
  it.each(allow)('allows %s', (p) => {
    expect(publicHostDecision(p)).toBe('allow');
  });

  const deny = [
    '/login',
    '/settings',
    '/recoveries',
    '/api/auth/me',
    '/api/auth/change-password',
    '/api/settings/users',
    '/api/fleet/listing',
    '/api/mobile/auth/login',
    '/design-preview',
    '/r/abc',
    '/q/token',
    '/api/runner/link',
    '/api/settings/users/5.png',
    '/api/fleet/listing.js',
    // Lookalikes of the vendor prefixes and the staff-side vendor admin stay off the edge.
    '/vendors',
    '/v-admin',
    '/vehicle-checks',
    '/api/vendors',
    '/api/vendorx/jobs',
    '/api/workshop/vendors',
    '/api/workshop/quotations/9/approve',
  ];
  it.each(deny)('denies %s', (p) => {
    expect(publicHostDecision(p)).toBe('deny');
  });

  it('redirects the bare root to /m', () => {
    expect(publicHostDecision('/')).toBe('redirect-to-m');
  });
});
