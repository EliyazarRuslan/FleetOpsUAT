import { describe, it, expect } from 'vitest';
import {
  getWebJwtSecret,
  getMobileJwtSecret,
  jwtSecretProblems,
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

describe('jwtSecretProblems', () => {
  it('is empty when both secrets are long and different', () => {
    expect(jwtSecretProblems({ JWT_SECRET: WEB, MOBILE_JWT_SECRET: MOBILE })).toEqual([]);
  });
  it('flags a missing mobile secret', () => {
    expect(jwtSecretProblems({ JWT_SECRET: WEB })).toEqual(['MOBILE_JWT_SECRET missing or shorter than 32 characters']);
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
