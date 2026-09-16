import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  canonicalExternalPublicHost,
  isPublicEdgeRequest,
  resolveSsoStartRedirect,
  resolveSsoCallbackRedirect,
  ssoRedirectUriAllowlist,
} from './sso-redirect';

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv('AZURE_AD_REDIRECT_URI', '');
  vi.stubEnv('AZURE_AD_PUBLIC_REDIRECT_URI', '');
  vi.stubEnv('AZURE_AD_MOBILE_REDIRECT_URI', '');
  vi.stubEnv('AZURE_AD_PUBLIC_MOBILE_REDIRECT_URI', '');
  vi.stubEnv('MOBILE_PUBLIC_HOSTS', '');
  vi.stubEnv('PUBLIC_APP_URL', '');
  vi.stubEnv('NODE_ENV', 'test');
});

function req(host: string) {
  return new NextRequest('http://localhost/api/auth/sso', { headers: { host } });
}

describe('canonicalExternalPublicHost', () => {
  it('skips .internal and returns the first browser-reachable host', () => {
    expect(
      canonicalExternalPublicHost(
        'fleetopsmobile-goldbellcorp.msappproxy.net,fleetops-mobile.internal',
      ),
    ).toBe('fleetopsmobile-goldbellcorp.msappproxy.net');
  });

  it('returns null when only internal aliases are listed', () => {
    expect(canonicalExternalPublicHost('fleetops-mobile.internal')).toBeNull();
  });
});

describe('resolveSsoStartRedirect', () => {
  it('uses PUBLIC_APP_URL on LAN when AZURE_AD_REDIRECT_URI unset', () => {
    vi.stubEnv('PUBLIC_APP_URL', 'https://fleetops.goldbell.com.sg');
    const choice = resolveSsoStartRedirect(req('fleetops.goldbell.com.sg'), 'web');
    expect(choice).toEqual({
      redirectUri: 'https://fleetops.goldbell.com.sg/api/auth/sso/callback',
      base: 'https://fleetops.goldbell.com.sg',
    });
  });

  it('uses AZURE_AD_REDIRECT_URI on LAN when set', () => {
    vi.stubEnv('AZURE_AD_REDIRECT_URI', 'https://fleetops.goldbell.com.sg/api/auth/sso/callback');
    vi.stubEnv('PUBLIC_APP_URL', 'https://ignored.example');
    const choice = resolveSsoStartRedirect(req('fleetops.goldbell.com.sg'), 'web');
    expect(choice?.redirectUri).toBe(
      'https://fleetops.goldbell.com.sg/api/auth/sso/callback',
    );
  });

  it('uses the external public host when Host is the App Proxy internal alias', () => {
    vi.stubEnv(
      'MOBILE_PUBLIC_HOSTS',
      'fleetopsmobile-goldbellcorp.msappproxy.net,fleetops-mobile.internal',
    );
    vi.stubEnv('AZURE_AD_REDIRECT_URI', 'https://fleetops.goldbell.com.sg/api/auth/sso/callback');
    vi.stubEnv('PUBLIC_APP_URL', 'https://fleetops.goldbell.com.sg');
    const choice = resolveSsoStartRedirect(req('fleetops-mobile.internal:4011'), 'web');
    expect(choice).toEqual({
      redirectUri:
        'https://fleetopsmobile-goldbellcorp.msappproxy.net/api/auth/sso/callback',
      base: 'https://fleetopsmobile-goldbellcorp.msappproxy.net',
    });
  });

  it('honours AZURE_AD_PUBLIC_REDIRECT_URI override on the public edge', () => {
    vi.stubEnv('MOBILE_PUBLIC_HOSTS', 'pub.example,fleetops-mobile.internal');
    vi.stubEnv(
      'AZURE_AD_PUBLIC_REDIRECT_URI',
      'https://custom.example/api/auth/sso/callback',
    );
    const choice = resolveSsoStartRedirect(req('fleetops-mobile.internal'), 'web');
    expect(choice?.redirectUri).toBe('https://custom.example/api/auth/sso/callback');
  });
});

describe('resolveSsoCallbackRedirect', () => {
  it('accepts an allow-listed redirectUri from state', () => {
    vi.stubEnv(
      'MOBILE_PUBLIC_HOSTS',
      'fleetopsmobile-goldbellcorp.msappproxy.net,fleetops-mobile.internal',
    );
    vi.stubEnv('AZURE_AD_REDIRECT_URI', 'https://fleetops.goldbell.com.sg/api/auth/sso/callback');
    const uri =
      'https://fleetopsmobile-goldbellcorp.msappproxy.net/api/auth/sso/callback';
    const choice = resolveSsoCallbackRedirect(req('fleetops-mobile.internal'), uri, 'web');
    expect(choice?.base).toBe('https://fleetopsmobile-goldbellcorp.msappproxy.net');
    expect(choice?.redirectUri).toBe(uri);
  });

  it('rejects a spoofed redirectUri not on the allow-list', () => {
    vi.stubEnv('AZURE_AD_REDIRECT_URI', 'https://fleetops.goldbell.com.sg/api/auth/sso/callback');
    const choice = resolveSsoCallbackRedirect(
      req('fleetops-mobile.internal'),
      'https://evil.example/api/auth/sso/callback',
      'web',
    );
    // Falls back to LAN static
    expect(choice?.redirectUri).toBe(
      'https://fleetops.goldbell.com.sg/api/auth/sso/callback',
    );
  });
});

describe('isPublicEdgeRequest / allowlist', () => {
  it('detects the internal App Proxy Host as public edge', () => {
    vi.stubEnv('MOBILE_PUBLIC_HOSTS', 'pub.example,fleetops-mobile.internal');
    expect(isPublicEdgeRequest(req('fleetops-mobile.internal'))).toBe(true);
    expect(isPublicEdgeRequest(req('fleetops.goldbell.com.sg'))).toBe(false);
  });

  it('includes both LAN and public web callback URIs', () => {
    vi.stubEnv('AZURE_AD_REDIRECT_URI', 'https://lan.example/api/auth/sso/callback');
    vi.stubEnv('MOBILE_PUBLIC_HOSTS', 'pub.example,fleetops-mobile.internal');
    const list = ssoRedirectUriAllowlist('web');
    expect(list.has('https://lan.example/api/auth/sso/callback')).toBe(true);
    expect(list.has('https://pub.example/api/auth/sso/callback')).toBe(true);
  });
});
