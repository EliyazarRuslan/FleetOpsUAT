import { describe, it, expect } from 'vitest';
import {
  parsePublicHosts,
  requestHost,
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

describe('requestHost', () => {
  it('prefers the first X-Forwarded-Host hop over Host', () => {
    const h = new Headers({ host: 'localhost:4010', 'x-forwarded-host': 'fleetops-m.goldbell.com.sg, other' });
    expect(requestHost(h)).toBe('fleetops-m.goldbell.com.sg');
  });
  it('falls back to Host and strips the port, lowercased', () => {
    expect(requestHost(new Headers({ host: 'Fleetops-M.goldbell.com.sg:4010' }))).toBe('fleetops-m.goldbell.com.sg');
  });
  it('returns empty string when neither header is present', () => {
    expect(requestHost(new Headers())).toBe('');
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
});

describe('publicHostDecision', () => {
  const allow = [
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
  ];
  it.each(deny)('denies %s', (p) => {
    expect(publicHostDecision(p)).toBe('deny');
  });

  it('redirects the bare root to /m', () => {
    expect(publicHostDecision('/')).toBe('redirect-to-m');
  });
});
