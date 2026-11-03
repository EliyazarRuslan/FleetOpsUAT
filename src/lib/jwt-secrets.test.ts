import { describe, it, expect } from 'vitest';
import {
  getWebJwtSecret,
  getMobileJwtSecret,
  getVendorJwtSecret,
  jwtSecretProblems,
  vendorPortalConfigProblems,
  assertJwtSecretIsolation,
} from './jwt-secrets';

const WEB = 'w'.repeat(32);
const MOBILE = 'm'.repeat(32);

describe('getWebJwtSecret / getMobileJwtSecret', () => {
  it('encodes JWT_SECRET', () => {
    expect(getWebJwtSecret({ JWT_SECRET: WEB })).toEqual(new TextEncoder().encode(WEB));
  });
  it('throws on a short or missing JWT_SECRET', () => {
    expect(() => getWebJwtSecret({})).toThrow(/JWT_SECRET/);
    expect(() => getWebJwtSecret({ JWT_SECRET: 'short' })).toThrow(/32/);
  });
  it('mobile prefers MOBILE_JWT_SECRET and falls back to JWT_SECRET', () => {
    expect(getMobileJwtSecret({ JWT_SECRET: WEB, MOBILE_JWT_SECRET: MOBILE })).toEqual(new TextEncoder().encode(MOBILE));
    expect(getMobileJwtSecret({ JWT_SECRET: WEB })).toEqual(new TextEncoder().encode(WEB));
  });
});

describe('getVendorJwtSecret', () => {
  it('encodes VENDOR_JWT_SECRET and never falls back', () => {
    expect(getVendorJwtSecret({ VENDOR_JWT_SECRET: 'v'.repeat(32) })).toEqual(new TextEncoder().encode('v'.repeat(32)));
    expect(() => getVendorJwtSecret({ JWT_SECRET: WEB })).toThrow(/VENDOR_JWT_SECRET/);
    expect(() => getVendorJwtSecret({ VENDOR_JWT_SECRET: 'short' })).toThrow(/32/);
  });
});

describe('jwtSecretProblems', () => {
  it('is empty when both secrets are long and different', () => {
    expect(jwtSecretProblems({ JWT_SECRET: WEB, MOBILE_JWT_SECRET: MOBILE })).toEqual([]);
  });
  it('flags a missing mobile secret', () => {
    expect(jwtSecretProblems({ JWT_SECRET: WEB })).toEqual(['MOBILE_JWT_SECRET missing or shorter than 32 characters']);
  });
  it('vendor secret is required and isolated only when the portal is enabled', () => {
    const base = { JWT_SECRET: 'w'.repeat(32), MOBILE_JWT_SECRET: 'm'.repeat(32) };
    expect(jwtSecretProblems(base)).toEqual([]);
    expect(jwtSecretProblems({ ...base, VENDOR_PORTAL_ENABLED: '1' }))
      .toContain('VENDOR_JWT_SECRET missing or shorter than 32 characters');
    expect(jwtSecretProblems({ ...base, VENDOR_PORTAL_ENABLED: '1', VENDOR_JWT_SECRET: 'w'.repeat(32) }))
      .toContain('VENDOR_JWT_SECRET must differ from JWT_SECRET and MOBILE_JWT_SECRET');
    expect(jwtSecretProblems({ ...base, VENDOR_PORTAL_ENABLED: '1', VENDOR_JWT_SECRET: 'm'.repeat(32) }))
      .toContain('VENDOR_JWT_SECRET must differ from JWT_SECRET and MOBILE_JWT_SECRET');
    expect(jwtSecretProblems({
      ...base, VENDOR_PORTAL_ENABLED: '1', VENDOR_JWT_SECRET: 'v'.repeat(32), VENDOR_PORTAL_SYSTEM_USER_ID: '1',
    })).toEqual([]);
  });
  it('VENDOR_PORTAL_SYSTEM_USER_ID is required (a positive INT) only when the portal is enabled', () => {
    const base = { JWT_SECRET: 'w'.repeat(32), MOBILE_JWT_SECRET: 'm'.repeat(32), VENDOR_JWT_SECRET: 'v'.repeat(32) };
    const problem = 'VENDOR_PORTAL_SYSTEM_USER_ID missing or not a positive staff user id';
    expect(jwtSecretProblems(base)).toEqual([]);
    expect(jwtSecretProblems({ ...base, VENDOR_PORTAL_ENABLED: '1' })).toEqual([problem]);
    expect(jwtSecretProblems({ ...base, VENDOR_PORTAL_ENABLED: '1', VENDOR_PORTAL_SYSTEM_USER_ID: 'admin' })).toEqual([problem]);
    expect(vendorPortalConfigProblems({ ...base, VENDOR_PORTAL_ENABLED: '1', VENDOR_PORTAL_SYSTEM_USER_ID: '0' })).toEqual([problem]);
    expect(vendorPortalConfigProblems({ ...base, VENDOR_PORTAL_ENABLED: '1', VENDOR_PORTAL_SYSTEM_USER_ID: '12' })).toEqual([]);
    expect(() => assertJwtSecretIsolation({ ...base, NODE_ENV: 'production', VENDOR_PORTAL_ENABLED: '1' }))
      .toThrow(/VENDOR_PORTAL_SYSTEM_USER_ID/);
  });
  it('flags identical secrets', () => {
    expect(jwtSecretProblems({ JWT_SECRET: WEB, MOBILE_JWT_SECRET: WEB })).toEqual(['MOBILE_JWT_SECRET must differ from JWT_SECRET']);
  });
});

describe('assertJwtSecretIsolation', () => {
  it('is a no-op outside production', () => {
    expect(() => assertJwtSecretIsolation({ NODE_ENV: 'development', JWT_SECRET: WEB })).not.toThrow();
    expect(() => assertJwtSecretIsolation({ NODE_ENV: 'test' })).not.toThrow();
  });
  it('throws in production when secrets are shared or missing', () => {
    expect(() => assertJwtSecretIsolation({ NODE_ENV: 'production', JWT_SECRET: WEB })).toThrow(/refusing to start/);
    expect(() => assertJwtSecretIsolation({ NODE_ENV: 'production', JWT_SECRET: WEB, MOBILE_JWT_SECRET: WEB })).toThrow(/differ/);
  });
  it('passes in production when isolated', () => {
    expect(() => assertJwtSecretIsolation({ NODE_ENV: 'production', JWT_SECRET: WEB, MOBILE_JWT_SECRET: MOBILE })).not.toThrow();
  });
});
